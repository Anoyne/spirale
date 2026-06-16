import { GoogleGenerativeAI } from "@google/generative-ai";
import { logger } from "./logger";

if (!process.env.GEMINI_API_KEY) {
  throw new Error("GEMINI_API_KEY environment variable is required");
}

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

export interface TestStepSpec {
  action: string;
  description: string;
  selector?: string;
  value?: string;
  url?: string;
  key?: string;
  attribute?: string;
  count?: number;
}

const ACTION_CATALOG = `
Available actions (use ONLY these exact action names):
- navigate: go to a URL — { action: "navigate", url: "https://...", description: "..." }
- click: click an element — { action: "click", selector: "...", description: "..." }
- double_click: double-click — { action: "double_click", selector: "...", description: "..." }
- right_click: right-click — { action: "right_click", selector: "...", description: "..." }
- hover: hover over element — { action: "hover", selector: "...", description: "..." }
- fill: clear and fill input — { action: "fill", selector: "...", value: "...", description: "..." }
- clear: clear an input — { action: "clear", selector: "...", description: "..." }
- append: type without clearing — { action: "append", selector: "...", value: "...", description: "..." }
- press_sequentially: type char by char — { action: "press_sequentially", selector: "...", value: "...", description: "..." }
- select_option: select dropdown — { action: "select_option", selector: "...", value: "...", description: "..." }
- check: check checkbox — { action: "check", selector: "...", description: "..." }
- uncheck: uncheck checkbox — { action: "uncheck", selector: "...", description: "..." }
- press_key: press keyboard key — { action: "press_key", key: "Enter|Tab|Escape|ArrowDown|...", description: "..." }
- focus: focus element — { action: "focus", selector: "...", description: "..." }
- blur: blur element — { action: "blur", selector: "...", description: "..." }
- scroll_to_element: scroll element into view — { action: "scroll_to_element", selector: "...", description: "..." }
- drag_and_drop: drag from source to target — { action: "drag_and_drop", selector: "sourceSelector", value: "targetSelector", description: "..." }
- assert_visible: assert element exists and is visible — { action: "assert_visible", selector: "...", description: "..." }
- assert_not_visible: assert element is hidden — { action: "assert_not_visible", selector: "...", description: "..." }
- assert_text: assert element contains text — { action: "assert_text", selector: "...", value: "expectedText", description: "..." }
- assert_value: assert input has value — { action: "assert_value", selector: "...", value: "expectedValue", description: "..." }
- assert_attribute: assert element attribute — { action: "assert_attribute", selector: "...", attribute: "attrName", value: "expectedValue", description: "..." }
- assert_count: assert element count — { action: "assert_count", selector: "...", count: N, description: "..." }
- go_back: browser back button — { action: "go_back", description: "..." }
- go_forward: browser forward button — { action: "go_forward", description: "..." }
- refresh: reload page — { action: "refresh", description: "..." }
- wait_for_navigation: wait for page load — { action: "wait_for_navigation", description: "..." }
- wait_for_selector: wait for element to appear — { action: "wait_for_selector", selector: "...", description: "..." }
- screenshot: capture the current page state — { action: "screenshot", description: "..." }
- wait: wait N milliseconds — { action: "wait", value: "1000", description: "..." }
`;

export async function generateTestSteps(url: string, instructions: string): Promise<TestStepSpec[]> {
  const model = genAI.getGenerativeModel({
    model: "gemini-2.5-flash",
    generationConfig: {
      maxOutputTokens: 16384,
      responseMimeType: "application/json",
    },
  });

  const prompt = `You are an expert QA automation engineer. Generate a complete, precise Playwright test script as a JSON array.

TARGET URL: ${url}
TEST INSTRUCTIONS:
${instructions}

${ACTION_CATALOG}

RULES:
1. Return ONLY a valid JSON array of step objects — no markdown, no comments, no other text
2. Always start with { "action": "navigate", "url": "${url}", "description": "Open the target site" }
3. For selectors, prefer robust approaches:
   - Text: "button:has-text('Submit')", ":text('Sign in')"
   - Role: "[role=button]:has-text('Login')", "input[placeholder='Username']"
   - CSS: "#id", ".class", "input[name='email']"
   - Avoid fragile absolute CSS paths
4. After any navigation-triggering click, add { "action": "wait_for_navigation", "description": "Wait for page to load" }
5. Use fill (not append) for form inputs unless explicitly appending
6. Be thorough — cover every step in the instructions
7. For complex instructions, generate all required intermediate steps
8. Steps execute sequentially — if a step fails, the test stops
9. When instructions say "take a screenshot", "capture", or "prendre une capture d'écran", use { "action": "screenshot", "description": "..." }
10. For wait_for_selector, use STABLE CSS selectors only (e.g. ".feed-item", ".post-container") — do NOT use :has-text() inside wait_for_selector. For text-based assertions use assert_visible or assert_text instead
11. After submitting a form or clicking a submit button, add a short wait: { "action": "wait", "value": "2000", "description": "Wait for submission to process" }

Return the complete JSON array now:`;

  logger.info({ url, instructions: instructions.substring(0, 100) }, "Generating test steps with Gemini");

  const result = await model.generateContent(prompt);
  const text = result.response.text().trim();

  let steps: TestStepSpec[];
  try {
    steps = JSON.parse(text) as TestStepSpec[];
  } catch {
    const match = text.match(/\[[\s\S]*\]/);
    if (match) {
      steps = JSON.parse(match[0]) as TestStepSpec[];
    } else {
      throw new Error(`Gemini returned invalid JSON. Response: ${text.substring(0, 300)}`);
    }
  }

  if (!Array.isArray(steps)) throw new Error("Gemini response is not a JSON array");
  logger.info({ count: steps.length }, "Generated test steps");
  return steps;
}

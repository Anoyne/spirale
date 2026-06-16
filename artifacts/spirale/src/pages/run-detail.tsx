import { useEffect, useState, useRef } from "react";
import { Layout } from "@/components/layout";
import { useRoute } from "wouter";
import { useGetRun, useGetRunSteps, useGetRunScreenshots } from "@workspace/api-client-react";
import { TestStep, Screenshot } from "@workspace/api-client-react/src/generated/api.schemas";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CheckCircle2, XCircle, Clock, Terminal, Activity, FileText, Download, ExternalLink, Loader2 } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { Skeleton } from "@/components/ui/skeleton";
import { useQueryClient } from "@tanstack/react-query";
import { getGetRunQueryKey } from "@workspace/api-client-react";

export function RunDetail() {
  const [, params] = useRoute("/runs/:id");
  const id = params?.id ? parseInt(params.id, 10) : 0;
  const queryClient = useQueryClient();

  const { data: run, isLoading: loadingRun } = useGetRun(id, {
    query: {
      enabled: !!id,
      refetchInterval: (query) => {
        const status = query.state.data?.status;
        return status === "running" || status === "pending" ? 1500 : false;
      },
    },
  });

  const { data: initialSteps } = useGetRunSteps(id, { query: { enabled: !!id } });
  const { data: initialScreenshots } = useGetRunScreenshots(id, { query: { enabled: !!id } });

  const [liveSteps, setLiveSteps] = useState<TestStep[]>([]);
  const [liveScreenshots, setLiveScreenshots] = useState<Screenshot[]>([]);
  const [logs, setLogs] = useState<string[]>([]);
  const [selectedScreenshot, setSelectedScreenshot] = useState<string | null>(null);
  const [sseConnected, setSseConnected] = useState(false);
  const [runDone, setRunDone] = useState(false);

  const logBottomRef = useRef<HTMLDivElement>(null);
  const stepsBottomRef = useRef<HTMLDivElement>(null);

  // Seed from server-fetched data (for page reloads on completed runs)
  useEffect(() => {
    if (initialSteps && initialSteps.length > 0) setLiveSteps(initialSteps);
  }, [initialSteps]);

  useEffect(() => {
    if (initialScreenshots && initialScreenshots.length > 0) setLiveScreenshots(initialScreenshots);
  }, [initialScreenshots]);

  // SSE — connect once on mount, regardless of run status.
  // The server replays everything for completed runs, so no race condition.
  useEffect(() => {
    if (!id) return;

    const eventSource = new EventSource(`/api/runs/${id}/stream`);

    eventSource.onopen = () => setSseConnected(true);

    eventSource.onmessage = (e) => {
      try {
        const data = JSON.parse(e.data);

        if (data.type === "step") {
          setLiveSteps((prev) => {
            const idx = prev.findIndex((s) => s.id === data.step.id);
            if (idx >= 0) {
              const next = [...prev];
              next[idx] = data.step;
              return next;
            }
            return [...prev, data.step].sort((a, b) => a.stepIndex - b.stepIndex);
          });
        } else if (data.type === "screenshot") {
          setLiveScreenshots((prev) => {
            if (prev.some((s) => s.id === data.screenshot.id)) return prev;
            return [...prev, data.screenshot];
          });
        } else if (data.type === "log") {
          setLogs((prev) => [...prev, data.message]);
        } else if (data.type === "done") {
          setRunDone(true);
          // Refresh the run query so the header shows the final status
          queryClient.invalidateQueries({ queryKey: getGetRunQueryKey(id) });
          eventSource.close();
        } else if (data.type === "error") {
          setLogs((prev) => [...prev, `ERROR: ${data.message}`]);
          setRunDone(true);
          queryClient.invalidateQueries({ queryKey: getGetRunQueryKey(id) });
          eventSource.close();
        }
      } catch (err) {
        console.error("SSE parse error", err);
      }
    };

    eventSource.onerror = () => {
      setSseConnected(false);
    };

    return () => {
      eventSource.close();
      setSseConnected(false);
    };
  }, [id, queryClient]);

  // Auto-scroll logs to bottom whenever new logs arrive
  useEffect(() => {
    logBottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [logs]);

  // Auto-scroll steps to bottom when new steps arrive
  useEffect(() => {
    stepsBottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [liveSteps]);

  const isActive = run?.status === "running" || run?.status === "pending";

  const getStatusBadge = (status: string | undefined) => {
    switch (status) {
      case "passed":
        return <Badge className="bg-emerald-500/10 text-emerald-500 border-emerald-500/20">Passed</Badge>;
      case "failed":
        return <Badge variant="destructive" className="bg-rose-500/10 text-rose-500 border-rose-500/20">Failed</Badge>;
      case "running":
        return (
          <Badge variant="secondary" className="bg-primary/10 text-primary border-primary/20 flex items-center gap-1.5">
            <Loader2 className="w-3 h-3 animate-spin" /> Running
          </Badge>
        );
      case "pending":
        return (
          <Badge variant="secondary" className="bg-amber-500/10 text-amber-500 border-amber-500/20 flex items-center gap-1.5">
            <Loader2 className="w-3 h-3 animate-spin" /> Pending
          </Badge>
        );
      default:
        return <Badge variant="outline" className="text-muted-foreground">Unknown</Badge>;
    }
  };

  const getStepIcon = (status: string) => {
    switch (status) {
      case "passed":
        return <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0" />;
      case "failed":
        return <XCircle className="w-5 h-5 text-rose-500 shrink-0" />;
      case "running":
        return <Loader2 className="w-5 h-5 text-primary animate-spin shrink-0" />;
      case "skipped":
        return <Clock className="w-5 h-5 text-muted-foreground/40 shrink-0" />;
      default:
        return <Clock className="w-5 h-5 text-muted-foreground shrink-0" />;
    }
  };

  if (!id) return null;

  return (
    <Layout>
      <div className="p-6 md:p-10 max-w-7xl mx-auto space-y-6">
        {loadingRun ? (
          <Skeleton className="h-24 w-full" />
        ) : run ? (
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-6 rounded-lg bg-card/50 backdrop-blur border border-border/50">
            <div>
              <div className="flex items-center gap-3 mb-2">
                {getStatusBadge(run.status)}
                <a
                  href={run.url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xl font-semibold hover:underline flex items-center gap-2"
                >
                  {run.url} <ExternalLink className="w-4 h-4 text-muted-foreground" />
                </a>
              </div>
              <p className="text-sm text-muted-foreground">
                Started {formatDistanceToNow(new Date(run.createdAt), { addSuffix: true })}
              </p>
              {run.errorMessage && (
                <p className="mt-2 text-sm text-rose-400 font-mono bg-rose-500/10 px-3 py-2 rounded border border-rose-500/20">
                  {run.errorMessage}
                </p>
              )}
            </div>
            {run.durationMs ? (
              <div className="text-right">
                <div className="text-2xl font-mono">{(run.durationMs / 1000).toFixed(2)}s</div>
                <div className="text-sm text-muted-foreground">Total Duration</div>
              </div>
            ) : isActive ? (
              <div className="text-right">
                <div className="text-sm text-muted-foreground flex items-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" /> Executing…
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        <Tabs defaultValue="live" className="w-full">
          <TabsList className="bg-card/50 backdrop-blur border border-border/50">
            <TabsTrigger
              value="live"
              className="data-[state=active]:bg-primary/20 data-[state=active]:text-primary"
            >
              Live Progress
            </TabsTrigger>
            <TabsTrigger
              value="report"
              className="data-[state=active]:bg-primary/20 data-[state=active]:text-primary"
              disabled={isActive}
            >
              Allure Report
            </TabsTrigger>
          </TabsList>

          <TabsContent value="live" className="mt-6 space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* Steps + screenshots */}
              <div className="lg:col-span-2 space-y-6">
                <div className="bg-card/50 backdrop-blur border border-border/50 rounded-lg p-6">
                  <h3 className="text-lg font-medium mb-4 flex items-center gap-2">
                    <Activity className="w-5 h-5" /> Execution Timeline
                    {isActive && (
                      <span className="ml-auto flex items-center gap-1.5 text-xs text-primary font-normal">
                        <span className="w-2 h-2 rounded-full bg-primary animate-pulse" /> Live
                      </span>
                    )}
                  </h3>
                  <div className="space-y-3 max-h-[500px] overflow-y-auto pr-1">
                    {liveSteps.length === 0 ? (
                      <div className="flex items-center gap-3 text-muted-foreground text-sm py-4">
                        {isActive ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            Generating steps with AI…
                          </>
                        ) : (
                          "No steps yet."
                        )}
                      </div>
                    ) : (
                      liveSteps.map((step) => (
                        <div
                          key={step.id}
                          className={`flex items-start gap-4 p-4 rounded-md border transition-colors ${
                            step.status === "running"
                              ? "border-primary/50 bg-primary/5"
                              : step.status === "failed"
                              ? "border-rose-500/30 bg-rose-500/5"
                              : step.status === "passed"
                              ? "border-emerald-500/20 bg-emerald-500/5"
                              : "border-border/40 bg-background/30"
                          }`}
                        >
                          <div className="mt-0.5">{getStepIcon(step.status)}</div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-medium text-sm font-mono uppercase tracking-wide text-muted-foreground">
                                {step.action}
                              </span>
                              <span className="text-xs font-mono text-muted-foreground shrink-0">
                                {step.durationMs ? `${step.durationMs}ms` : ""}
                              </span>
                            </div>
                            <p className="text-sm mt-0.5">{step.description}</p>
                            {step.selector && (
                              <p className="text-xs text-muted-foreground/60 font-mono mt-1 truncate">
                                selector: {step.selector}
                              </p>
                            )}
                            {step.errorMessage && (
                              <div className="mt-2 text-xs text-rose-400 bg-rose-500/10 p-2 rounded border border-rose-500/20 font-mono break-words">
                                {step.errorMessage}
                              </div>
                            )}
                          </div>
                        </div>
                      ))
                    )}
                    <div ref={stepsBottomRef} />
                  </div>
                </div>

                {liveScreenshots.length > 0 && (
                  <div className="bg-card/50 backdrop-blur border border-border/50 rounded-lg p-6">
                    <h3 className="text-lg font-medium mb-4">Screenshots</h3>
                    <div className="flex gap-4 overflow-x-auto pb-4 custom-scrollbar">
                      {liveScreenshots.map((shot) => (
                        <div
                          key={shot.id}
                          className="shrink-0 cursor-pointer group"
                          onClick={() => setSelectedScreenshot(shot.imageUrl)}
                        >
                          <img
                            src={shot.imageUrl}
                            alt={shot.label || "Screenshot"}
                            className="h-32 rounded object-cover border border-border/50 group-hover:border-primary transition-colors"
                          />
                          <div className="text-xs text-muted-foreground mt-1 text-center font-mono">
                            {shot.label}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Live logs terminal */}
              <div className="bg-[#0c0c0c] border border-border/50 rounded-lg overflow-hidden flex flex-col h-[600px]">
                <div className="bg-[#1a1a1a] p-3 flex items-center gap-2 border-b border-border/50">
                  <Terminal className="w-4 h-4 text-muted-foreground" />
                  <span className="text-xs font-mono text-muted-foreground">Live Logs</span>
                  {sseConnected && isActive && (
                    <span className="ml-auto flex items-center gap-1 text-xs text-emerald-500">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                      connected
                    </span>
                  )}
                </div>
                <div className="p-4 flex-1 overflow-y-auto font-mono text-xs space-y-1 scroll-smooth">
                  {logs.length === 0 && (
                    <div className="text-muted-foreground/40 italic">Waiting for output…</div>
                  )}
                  {logs.map((log, i) => (
                    <div
                      key={i}
                      className={`leading-relaxed ${
                        log.startsWith("ERROR") || log.startsWith("FAILED")
                          ? "text-rose-400"
                          : log.startsWith("[") && log.includes("]")
                          ? "text-cyan-400"
                          : "text-green-400"
                      }`}
                    >
                      {`> ${log}`}
                    </div>
                  ))}
                  {isActive && (
                    <div className="text-green-400 animate-pulse">_</div>
                  )}
                  <div ref={logBottomRef} />
                </div>
              </div>
            </div>
          </TabsContent>

          <TabsContent value="report" className="mt-6">
            <div className="bg-card/50 backdrop-blur border border-border/50 rounded-lg p-6 space-y-8">
              <div className="flex justify-between items-center border-b border-border/50 pb-6">
                <div>
                  <h2 className="text-2xl font-semibold mb-2">Test Execution Report</h2>
                  <p className="text-muted-foreground text-sm">Detailed summary and artifact collection.</p>
                </div>
                <a
                  href={`/api/runs/${id}/pdf`}
                  download
                  className="inline-flex items-center justify-center whitespace-nowrap rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 border border-input bg-background hover:bg-accent hover:text-accent-foreground h-9 px-4 py-2 gap-2"
                >
                  <Download className="w-4 h-4" /> Download PDF
                </a>
              </div>

              {run && (
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  <div className="p-4 bg-background/50 rounded-md border border-border/50">
                    <div className="text-sm text-muted-foreground mb-1">Total Steps</div>
                    <div className="text-2xl font-bold">{run.totalSteps || 0}</div>
                  </div>
                  <div className="p-4 bg-emerald-500/5 rounded-md border border-emerald-500/20">
                    <div className="text-sm text-emerald-500 mb-1">Passed</div>
                    <div className="text-2xl font-bold text-emerald-500">{run.passedSteps || 0}</div>
                  </div>
                  <div className="p-4 bg-rose-500/5 rounded-md border border-rose-500/20">
                    <div className="text-sm text-rose-500 mb-1">Failed</div>
                    <div className="text-2xl font-bold text-rose-500">{run.failedSteps || 0}</div>
                  </div>
                  <div className="p-4 bg-background/50 rounded-md border border-border/50">
                    <div className="text-sm text-muted-foreground mb-1">Duration</div>
                    <div className="text-2xl font-bold font-mono">
                      {run.durationMs ? `${(run.durationMs / 1000).toFixed(2)}s` : "-"}
                    </div>
                  </div>
                </div>
              )}

              <div>
                <h3 className="text-lg font-medium mb-4 flex items-center gap-2">
                  <FileText className="w-5 h-5" /> Detailed Steps
                </h3>
                <div className="rounded-md border border-border/50 overflow-hidden">
                  <table className="w-full text-sm text-left">
                    <thead className="bg-muted/50 text-muted-foreground uppercase">
                      <tr>
                        <th className="px-4 py-3 font-medium">#</th>
                        <th className="px-4 py-3 font-medium">Status</th>
                        <th className="px-4 py-3 font-medium">Action / Description</th>
                        <th className="px-4 py-3 font-medium">Duration</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/50">
                      {liveSteps.map((step) => (
                        <tr key={step.id} className="bg-background/30 hover:bg-muted/30">
                          <td className="px-4 py-3 font-mono text-muted-foreground">{step.stepIndex + 1}</td>
                          <td className="px-4 py-3">{getStepIcon(step.status)}</td>
                          <td className="px-4 py-3">
                            <div className="font-medium font-mono text-xs uppercase tracking-wide text-muted-foreground mb-0.5">
                              {step.action}
                            </div>
                            <div>{step.description}</div>
                            {step.errorMessage && (
                              <div className="text-rose-500 mt-1 font-mono text-xs">{step.errorMessage}</div>
                            )}
                          </td>
                          <td className="px-4 py-3 font-mono">
                            {step.durationMs ? `${step.durationMs}ms` : "-"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </TabsContent>
        </Tabs>
      </div>

      {selectedScreenshot && (
        <div
          className="fixed inset-0 z-[200] bg-black/90 flex items-center justify-center p-4"
          onClick={() => setSelectedScreenshot(null)}
        >
          <img
            src={selectedScreenshot}
            alt="Full screenshot"
            className="max-w-full max-h-full object-contain rounded"
          />
          <button
            className="absolute top-4 right-4 text-white hover:text-white/70"
            onClick={() => setSelectedScreenshot(null)}
          >
            <XCircle className="w-8 h-8" />
          </button>
        </div>
      )}
    </Layout>
  );
}

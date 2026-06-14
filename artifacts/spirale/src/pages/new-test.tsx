import { Layout } from "@/components/layout";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { useCreateRun } from "@workspace/api-client-react";
import { useLocation } from "wouter";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Play } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";

const formSchema = z.object({
  url: z.string().url("Must be a valid URL starting with http:// or https://"),
  instructions: z.string().min(5, "Instructions must be at least 5 characters long"),
});

export function NewTest() {
  const [, setLocation] = useLocation();
  const createRun = useCreateRun();
  const { toast } = useToast();

  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      url: "",
      instructions: "",
    },
  });

  function onSubmit(values: z.infer<typeof formSchema>) {
    createRun.mutate(
      { data: values },
      {
        onSuccess: (run) => {
          toast({ title: "Test run started!" });
          setLocation(`/runs/${run.id}`);
        },
        onError: () => {
          toast({ title: "Failed to start test.", variant: "destructive" });
        }
      }
    );
  }

  return (
    <Layout>
      <div className="p-6 md:p-10 max-w-3xl mx-auto">
        <div className="mb-8">
          <h1 className="text-3xl font-semibold mb-2">New Test Run</h1>
          <p className="text-muted-foreground">Describe what the AI agent should test on your website.</p>
        </div>

        <Card className="bg-card/50 backdrop-blur border-border/50">
          <CardHeader>
            <CardTitle>Test Configuration</CardTitle>
            <CardDescription>Provide a target URL and natural language instructions for the test.</CardDescription>
          </CardHeader>
          <CardContent>
            <Form {...form}>
              <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
                <FormField
                  control={form.control}
                  name="url"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Target URL</FormLabel>
                      <FormControl>
                        <Input placeholder="https://example.com" className="bg-background/50" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                
                <FormField
                  control={form.control}
                  name="instructions"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Instructions</FormLabel>
                      <FormControl>
                        <Textarea 
                          placeholder="e.g. Check that the login form shows errors on bad input, then test a successful login" 
                          className="min-h-[150px] bg-background/50 resize-y" 
                          {...field} 
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                
                <div className="flex justify-end pt-4">
                  <Button type="submit" disabled={createRun.isPending} className="gap-2">
                    <Play className="w-4 h-4" />
                    {createRun.isPending ? "Starting..." : "Start Test"}
                  </Button>
                </div>
              </form>
            </Form>
          </CardContent>
        </Card>
      </div>
    </Layout>
  );
}

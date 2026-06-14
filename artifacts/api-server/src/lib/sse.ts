import type { Response } from "express";

const clients = new Map<number, Set<Response>>();

export function addSSEClient(runId: number, res: Response): void {
  if (!clients.has(runId)) {
    clients.set(runId, new Set());
  }
  clients.get(runId)!.add(res);
}

export function removeSSEClient(runId: number, res: Response): void {
  clients.get(runId)?.delete(res);
  if (clients.get(runId)?.size === 0) {
    clients.delete(runId);
  }
}

export function broadcast(runId: number, data: unknown): void {
  const runClients = clients.get(runId);
  if (!runClients || runClients.size === 0) return;
  const payload = `data: ${JSON.stringify(data)}\n\n`;
  for (const client of runClients) {
    try {
      client.write(payload);
    } catch {
      runClients.delete(client);
    }
  }
}

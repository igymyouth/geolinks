export async function getRuntimeEnv(): Promise<Record<string, unknown> | undefined> {
  try {
    const mod = await import("cloudflare:workers");
    return mod.env as unknown as Record<string, unknown>;
  } catch {
    return undefined;
  }
}

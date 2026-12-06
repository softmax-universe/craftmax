// Project operator config into the environment inherited by tools/examples and
// secondary owner connections. Preserve the same precedence as fixture.mjs.
export function childEnvironment(config, env=process.env) {
  const host=env.MC_HOST ?? config.host ?? '127.0.0.1';
  const port=String(env.ADAPTER_PORT ?? config.port ?? 25680);
  const transport=env.CRAFTMAX_TRANSPORT ?? config.transport ?? 'ws';
  const credentials=Object.fromEntries([
    ['ADAPTER_AUTH','auth'],['ADAPTER_CA_FILE','ca_file'],
    ['ADAPTER_CERT_FILE','cert_file'],['ADAPTER_KEY_FILE','key_file'],
  ].flatMap(([key,field]) => env[key] ?? config[field] ? [[key,env[key] ?? config[field]]] : []));
  return {
    ...env, ...credentials, CRAFTMAX_TRANSPORT:transport, MC_HOST:host, ADAPTER_PORT:port,
    MC_PORT:String(env.MC_PORT ?? config.minecraft?.port ?? 25665),
    RCON_PORT:String(env.RCON_PORT ?? config.rcon?.port ?? 25675),
    CRAFTMAX_PROXY_URL:env.CRAFTMAX_PROXY_URL ?? config.url ?? `${transport}://${host}:${port}`,
    ...(env.ADAPTER_TOKEN_FILE ?? config.token_file ? {ADAPTER_TOKEN_FILE:env.ADAPTER_TOKEN_FILE ?? config.token_file} : {}),
  };
}

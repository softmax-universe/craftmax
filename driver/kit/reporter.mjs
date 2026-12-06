// Machine-readable event reporter; normal test diagnostics are captured too.
export default async function* reporter(source) {
  for await (const event of source) {
    if (!['test:pass','test:fail','test:diagnostic','test:summary','test:stdout','test:stderr'].includes(event.type)) continue;
    yield JSON.stringify(event, (_key,value)=>value instanceof Error ? {
      name:value.name,message:value.message,stack:value.stack,cause:value.cause,
      code:value.code,expected:value.expected,actual:value.actual,
    } : value)+'\n';
  }
}

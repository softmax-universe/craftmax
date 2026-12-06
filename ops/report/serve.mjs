#!/usr/bin/env node
import { ReportSnapshot, LookupAudit, readNDJSON, readCredential, serveReports } from './report.mjs';
// Credentials are separate from adapter/runtime tokens; never accept them in argv.
try {
  const [wire, journal, auditPath, ...extra] = process.argv.slice(2);
  if (!wire || !journal || !auditPath || extra.length || !process.env.CRAFTMAX_REPORT_TOKEN_FILE) throw Error('usage: CRAFTMAX_REPORT_TOKEN_FILE=... node ops/report/serve.mjs WIRE JOURNAL AUDIT');
  const credential = readCredential(process.env.CRAFTMAX_REPORT_TOKEN_FILE);
  const snapshot = new ReportSnapshot(readNDJSON(wire), readNDJSON(journal));
  const audit = new LookupAudit(auditPath, { protectPaths: [wire, journal, process.env.CRAFTMAX_REPORT_TOKEN_FILE] });
  const server = await serveReports({ snapshot, credential, audit, port: Number(process.env.CRAFTMAX_REPORT_PORT ?? 0) });
  console.log(`Report snapshot: http://127.0.0.1:${server.address().port}/lookup`);
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => server.close(() => audit.close()));
} catch { console.error('Report service startup refused (check private config and evidence)'); process.exitCode = 1; }

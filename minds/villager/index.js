// Node 22 resolves an explicit test directory via index.js. Dynamic import
// works with or without the future parent minds/package.json module type.
import('./validate-pack.test.mjs').catch(error => {
  console.error(error);
  process.exitCode = 1;
});

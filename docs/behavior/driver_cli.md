# Driver Command Line Behavior Contracts

Kind: contract

- **driver-cli.usage-errors-explained** `craftmax-drive` names what is wrong with a command line (missing or extra argument, invalid JSON, schema error) with a one-line usage hint and exits 2, before it reads a credential or connects. A failure after that exits 1 and prints no endpoint, token or token-file content. Witness: `driver/test/drive-cli.test.mjs`.

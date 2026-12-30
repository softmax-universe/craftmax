# JavaScript SDK Lifecycle and Operation Retention

Kind: contract

The [decision relayed from the owner-authorized assistant](https://github.com/softmax-universe/craftmax/pull/1376#issuecomment-8176179154)
authorizes the 1024-settled-ID window and requires this contract and its witnesses.
It replaces lifetime operation-specific validation of direct Connector responses
and the refusal to use an evicted non-text ID for text. It does not authorize
retries, loss of pending validation, or reuse of an already-used text ID.

- **sdk.receipt-size-limit** `Connector` and `networkSocket` accept an adapter message of up to 1,048,576 bytes over WS, WSS and TLS. A larger one, including fragments that only together exceed the limit, is never delivered to the application, and the adapter is sent close code 1009. Over WS and WSS the local close event reports 1006. Witness: `sdk/js/test/receipt-limit.test.mjs`.
- **sdk.failed-hello-teardown** After opening successfully, a Connector whose hello negotiation ultimately fails initiates its existing bounded transport close and preserves the original rejection. Refusal and response timeout release negotiation waiters/timers, without reconnecting or resending actions. The single permitted extended-hello `bad_args` fallback stays on the same usable connection; only ultimate failure closes it. Witness: `sdk/js/test/client.test.mjs`.
- **sdk.settled-operation-bound** Direct Connector and AgentSession retain at most 1024 settled IDs for response-operation lookup, oldest settlement first, including timeouts, failed sends, disconnect rejections and raw non-text writes; successful AgentSession responses may retire their lookup sooner. Nothing is retried. This bounds operation metadata, not the separate used-text-ID fence or caller-retained inbox. Witness: `sdk/js/test/client.test.mjs`.
- **sdk.pending-operation-validation** IDs with outstanding request instances are not evicted by unrelated settlements, even when another request, failed send or raw write shares that ID; their responses retain the first outstanding request's operation-specific validation until all instances settle. Raw writes (including failed writes) cannot replace that operation, and a response-waiting request for a different operation with the same pending ID is rejected before socket send or metadata mutation. Witness: `sdk/js/test/client.test.mjs`.
- **sdk.late-response-validation-window** Late or repeated responses use operation-specific validation while their ID is retained. After eviction they receive generic message-shape validation only: an otherwise valid result for another op is accepted, but a malformed result is still rejected in strict mode. Witness: `sdk/js/test/client.test.mjs`.
- **sdk.text-id-retention-fence** A direct Connector text request cannot reuse a retained non-text ID, but may use it after eviction through normal host text admission. Once an ID has been used for text, neither text nor non-text can reuse it for the lifetime of that Connector, even after operation-lookup eviction. Witness: `sdk/js/test/client.test.mjs`.

# Unsuccessful owner-pose D1b attempt

`owner-pose-roof-failure.jsonl.gz` preserves the actual public CLI output and full
source manifest from the first OWN05/minor execution at `bf4f04f6`.
It exited 1 after 119493 ms: required roof throughput was
112.59155590275579 blocks/min, below the unchanged 120 blocks/min gate.
No success row was promoted to canonical `d1b-product-stories.jsonl`.
The worker was also seeing native-thread exhaustion in a separate Fabric run;
that coincidence does not establish the roof failure's cause.

An earlier attempt was deliberately stopped when a further source repair became
necessary. Neither attempt is six-story qualification. Current-source qualification
still requires six actual successful public CLI executions (OWN05/07/20 x both
classes), stable full source manifests and independent owner/server assertions.
Do not refresh expected hashes or lower throughput limits to make this green.

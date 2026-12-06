# Farm profile implementation checkpoint (not whole-card acceptance)

The original card still requires mobile hostile-only combat, independent exact-head whole-feature review, assembled gates and CI, and squash merge. PR6 remains draft; this checkpoint is not approval or completion.

`raw-logs.tar.gz` preserves the unedited logs produced during this run. Extract here to inspect them.

- `physical-v16.log`: final passing owned Paper run of `driver/spike/client-farm-v2.mjs`, all nine survival operation wrappers installed, exact clean upstream 5effc0c6668f554775ab3b50255d4ef414305e9a. Four supported crop approach/breaks and four supported replant effects; independent RCON crop/seed/arrival; replay; actual raised-soil approach/till/sow; policy/Stop/deadline after confirmed harvest during final native planting look; policy/Stop after actual sent approach movement; combined reach and replant.
- `physical-v14.log`: earlier passing physical run before extra reach faults/combined test.
- Earlier physical logs are retained failures, not passes: sparse/capped ordinary crop observation; integer-coordinate RCON teleport centering; copied SDK schema before reinstall; native tool selector attempting to equip seed; transient native onGround cleanup; center-of-recessed-soil occlusion despite visible planting face; repeated age-zero native updates; hidden distant soil; fixture ID collision between harvest and Stop. None was repaired by fabricated observations or upstream patches.
- `driver-v1.tap`: assembled driver run, 1467 total, 1465 pass, 1 failure, 1 inherited Paper-only skip. The only failure is the deliberately stale executable AST/send-site census for changed/new modules; it MUST be reviewed and selectively refreshed, then full tests rerun. Do not call this all-green. The chained typecheck/diff commands did not run because test exit was nonzero.
- Adapter test and jar build succeeded before adding optional harvest.replant to the schema; rerun final assembled schema/head before ship.

Physical reach scope is honest: the crop starts just outside stationary reach and in the real ordinary near snapshot on an exposed supported platform. Ordinary crops beyond that snapshot can be absent even in clear air; no sixteen-block crop discovery claim. Till/sow uses ordinarily visible raised soil rather than pretending a hidden recessed center was perceived. The bridge's new reach radius cap is sixteen, not a discovery guarantee.

Additional review targets: replant native placement timeout/uncertain post-send cleanup; the scoped empty-hand tool-selector suppression; policy authorization for both crop and soil through synthetic mc.place; integration of new optional argument with generated declarations and SDK copies; admission loadout before navigation. No independent whole-feature review was performed in this run. Paper was stopped successfully at checkpoint.

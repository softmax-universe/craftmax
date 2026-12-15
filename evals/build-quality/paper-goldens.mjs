// Frozen (tree: v3 cohort, brown-wool trunk) from the offline authored reference scans and panel. These are
// expectations for Paper captures, not measurements from a Paper run.
import assert from 'node:assert/strict';

const imageDigests={
 cow:'sha256:91314f63b99479807503145765a4002606c0d735f6b57c520b91108cf7aec29d',
 'castle-tower':'sha256:87953aa03a34e915a7b425dbd8ebbea19ea5e0ec3b4fd5ada157c1163a45d78f',
 tree:'sha256:54a64cda18c640526242c461b53dadc9ce385b5c98553e1d9b52639b788abfa9'
};

export function assertRecordedGrade(caseId,capture,{status,passed,recognition,medians,quality}){
 assert.equal(capture.imageDigest,imageDigests[caseId],`${caseId} image digest`);
 assert.deepEqual({status,passed,recognition,medians,quality},{
  status:'graded',passed:true,recognition:true,quality:4,
  medians:{recognizability:4,proportions:4,consistency:4,detail:4,materials:4,appeal:4}
 },`${caseId} grade`);
}

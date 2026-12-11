// Frozen from the offline authored reference scans and panel. These are
// expectations for Paper captures, not measurements from a Paper run.
import assert from 'node:assert/strict';

const imageDigests={
 cow:'sha256:03f9df40fb92ff52263660469957ecac9ff9f1bbd36572cbe70469694c063238',
 'castle-tower':'sha256:87953aa03a34e915a7b425dbd8ebbea19ea5e0ec3b4fd5ada157c1163a45d78f',
 tree:'sha256:30317b99b6d7ed7b33b80978e9a086bb4ff04b5f206449c811022c5eca756c32'
};

export function assertRecordedGrade(caseId,capture,{status,passed,recognition,medians,quality}){
 assert.equal(capture.imageDigest,imageDigests[caseId],`${caseId} image digest`);
 assert.deepEqual({status,passed,recognition,medians,quality},{
  status:'graded',passed:true,recognition:true,quality:4,
  medians:{recognizability:4,proportions:4,consistency:4,detail:4,materials:4,appeal:4}
 },`${caseId} grade`);
}

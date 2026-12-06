---
status: idea
priority: medium
issue: 192
source: throughput-budget (#36); binding internal scope ruling on t_13d93f36f2754f04
created: 2026-12-05
---

# Fold the measured optional-tier recommendation into the server operator integration contract

Tracking issue: [#192](https://github.com/softmax-universe/craftmax/issues/192).

## Problem / Motivation

The throughput work (#36) measures required and optional actions on a disposable
reference fixture. Its recommendation belongs in an internal evidence document
until the contract owner (the server operator) decides whether to absorb it into integration.md.
The measurement card is explicitly forbidden from editing frozen partner docs.

## Proposed Design

After #36 lands, review its committed JSON and the proposed sentence in
`docs/evidence/throughput/README.md`. Route that evidence and sentence to the
contract owner. Only a separately authorized contract edit may update
`docs/integration.md`; link the evidence without internal runtime names.

Required invariant: the server operator owns the adapter, rules and partner contract, composite
acts remain optional, and David owns launch thresholds and model decisions.
Suggested mechanism: an evidence-linked sentence reviewed by the contract owner;
this idea neither authorizes delivery nor changes any operation.

## What Not to Take / Non-Goals

No new act, adapter tuning, production delivery, model/provider choice or launch
threshold. No partner-doc edits in this idea-recording PR. Do not infer a general
whole-job speedup from one recorded/scripted reference-fixture measurement.

## Acceptance Criteria

- [ ] The contract owner reviews the #36 evidence and records accept/defer/reject.
- [ ] If separately authorized, integration.md absorbs one evidence-linked optional-tier recommendation without internal runtime names; otherwise record the deferral/rejection here without editing the contract.
- [ ] Optional capabilities remain optional, and the launch Work rate gate remains David's decision rather than a reference-fixture threshold.

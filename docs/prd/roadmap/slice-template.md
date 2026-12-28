# Zenith implementation slice template

Use this format after the phase and sub-segment boundaries are approved. A slice should yield a demonstrable feature, a reliable integration seam or a specific backend behavior that can be independently tested.

## Slice `<phase>.<sub-segment>.<slice>` — `<outcome>`

**Status**: Proposed / approved / implemented / reviewed / verified / integrated

**Assigned role**: Implementation agent, review agent, or integration agent. Mark whether the assignment can proceed independently or requires human input, credentials or a design decision.

**Goal**

Describe the user or system behavior this slice delivers in one sentence.

**Dependencies and context**

- Prerequisite slices and the approved interfaces they provide.
- Required PRD, phase, source files and official technical references.
- Open decisions or environment prerequisites that must be resolved before dispatch.

**Scope and boundaries**

- Smallest complete path through the required layers.
- Expected inputs, outputs, errors and permissions.
- What remains with other slices or Xiaohua's design work.

**Owned files**

List files to create or modify and read-only reference files. Treat `.agent/templates/dependencies_template.yaml` as the schema for exclusive file ownership when executable dependency packets are prepared. Assign shared entry points and configuration to the designated integrator rather than multiple parallel writers.

**Acceptance criteria**

- [ ] A concrete successful outcome.
- [ ] Required failure-path, authorization or state-consistency behavior.
- [ ] A standalone demonstration, targeted test or inspection that establishes the slice's contract.

**Verification to run after approval**

List project-specific commands or manual scenarios, expected results and any separate browser/remote prerequisites. Record tests written separately from tests actually run.

**Implementation handoff**

- Changed files and integration interface.
- Actual implementation status and tests added.
- Pending review, verification, known risks and any deviation from the plan.

**Independent review and integration**

- Review findings with severity, exact location and affected acceptance criterion.
- Required fixes and approval status.
- Integrated revision or branch and verification evidence when available.

When working in parallel, an approved slice and its dependency packet become the scope of the implementation assignment. Keep HTTP and database contracts aligned with the canonical plans. Obtain explicit human approval before executing any verification. Browser and end-to-end checks require separate approval.

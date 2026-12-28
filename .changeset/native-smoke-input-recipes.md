---
"@get-modular/effect": patch
---

Allow native smoke tests to supply a synchronous input-record recipe for each
actual attempt. Existing static input records keep their reuse semantics. The
recipe creates borrowed views only; it adds no acquisition or disposal owner.

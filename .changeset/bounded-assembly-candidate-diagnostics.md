---
"@get-modular/core": patch
"@get-modular/assembly": patch
---

Bound distinct diagnostic candidate snapshots during Assembly profile completion. Repeated slots still share their full immutable candidate arrays. Dense ambiguous profiles exceeding the allocation ceiling now fail with the existing preparation-limit code before Core or factories; explicit valid bindings retain their existing behavior. Improve the bounded startup guidance for package-copy and executor-family mismatches.

Advance Core and Assembly together under the exact-pair rule. Core runtime and public declarations are unchanged.

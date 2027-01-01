# History TEST feature

## Feature card

- Purpose: give a Host a read-only view of confirmed project rename history.
- Parent: none.
- Publishes: `example/history/tab` r1 for the Host view.
- Consumes: `example/projects/history` r1 from Projects.
- Modules: `example/history/tab/default` forwards history requests through the Projects query port.
- Sub-features: none.
- Expected growth: presentation adapters consuming the tab's existing query.
- Likely split seams: an independently assembled presenter remains a sibling feature.
- Split signals now: 1/12 modules, 1/20 use cases, depth 1/3, aggregates: none.

Projects owns the recorded history. Removing the History view leaves the Projects query and its records available.

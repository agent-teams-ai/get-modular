# Data inputs for the CMS check

These files are the exact profile and retained review archive at Extension Foundation
commit `78926ef95b1d43010e35e56cde8866566c834af1`. The source paths are
`architecture/host-consumer-profile.json` and
`docs/research/evidence/cms-review-a891365.tar.gz`.

The profile pins Get Modular `a89136533ee2fbb3072dcb116efcf25f920ebe2e`.
The full document in the archive matches the independently retained R0.2
document bytes at `f9b4a0e679505540c019cfe4a518c3af19698269`.
Both full documents have SHA-256
`2fd49347b46b6b32c57cf3c04021c66116bbfd21311ef7491e38601918920317`.
The archive has SHA-256
`4a12fc41ae19a7321cf092d256696c4068634a24b82143d51414febdf4532880`.

The command tests materialize inert roots and declarations in a temporary
project. The Host's product gate is outside this fixture.

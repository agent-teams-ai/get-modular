// Installed from the downloaded registry archive, outside the source workspace.
import { createLifecycleKernel } from "@get-modular/lifecycle-kernel";

const kernel = createLifecycleKernel();
const generation = kernel.stage();
const custody = kernel.retainCustody(generation);
if (!custody.ok || !kernel.activate(generation).ok) throw Error("release.lifecycle.activate");
const call = kernel.beginCall(generation);
if (!call.ok || !kernel.checkCall(call.value).ok) throw Error("release.lifecycle.call");
// @ts-expect-error retained custody does not grant call authority
if (false) kernel.checkCall(custody.value);
if (!kernel.retire(generation).ok || kernel.checkCall(call.value).ok) throw Error("release.lifecycle.revoke");
if (kernel.finishRetirement(generation).ok) throw Error("release.lifecycle.retained");
if (!kernel.release(call.value).ok || !kernel.release(custody.value).ok
  || !kernel.finishRetirement(generation).ok) throw Error("release.lifecycle.retirement");

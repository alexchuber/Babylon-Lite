// AnimationGroupMask — include/exclude animation targets by name.
// Mirrors Babylon.js AnimationGroupMask / AnimationGroupMaskMode: a mask is
// attached to an AnimationGroup (group.mask) and filters which targets animate.
// Pure state — no methods; behaviour lives in standalone functions.
//
// Fully opt-in: the first call to `createAnimationGroupMask` installs the resolver
// the animation controller uses to skip masked targets. Animated scenes that never
// create a mask don't pull this module, so the controller's masking branch folds
// away — they stay byte-identical.

import { _installAnimationMaskResolver } from "../skeleton/skeleton-updater.js";
import type { MorphBinding } from "./types.js";
import { F32 } from "../engine/typed-arrays.js";

/** Mode controlling how an {@link AnimationGroupMask} filters targets. */
export enum AnimationGroupMaskMode {
    /** Only listed target names animate; other TRS targets use rest pose and morph weights hold. */
    Include = 0,
    /** Listed TRS targets use rest pose and listed morph weights hold; other targets animate. */
    Exclude = 1,
}

/**
 * Filter applied to an {@link AnimationGroup} (via `group.mask`) that restricts which
 * targets the group animates, matched by target name.
 *
 * A target is identified by its node/bone name or individual morph target name. A node
 * name selects all morph weights on that node; a morph name selects that weight only.
 * The same mask can be reused across groups whose targets have the same names.
 * Matching is exact and case-sensitive. Masked TRS channels use the bind/rest pose;
 * masked morph weights keep their current values.
 *
 * Pure state: create with {@link createAnimationGroupMask} and read membership with
 * {@link animationGroupMaskRetainsTarget}. To change an active mask, toggle `mode` or
 * `disabled`, or replace the `names` array (assign a new array, or push/pop): the
 * controller re-resolves whenever `mode`, `disabled`, the `names` array reference, or
 * its length changes. Editing `names` in place at the same length (e.g. `names[0] = …`
 * or reordering) is NOT detected — assign a new `names` array, or reassign `group.mask`,
 * to apply such a change.
 */
export interface AnimationGroupMask {
    /** How `names` is interpreted (Include vs Exclude). */
    mode: AnimationGroupMaskMode;
    /** Target (node/bone or individual morph target) names listed by the mask. */
    names: string[];
    /** When true the mask is ignored and every target animates (default false). */
    disabled: boolean;
}

/**
 * Whether the mask retains (keeps animating) the given target name.
 *
 * Mirrors Babylon.js `AnimationGroupMask.retainsTarget`: in Include mode a name is
 * retained when it is listed; in Exclude mode a name is retained when it is NOT listed.
 * A disabled mask retains every name.
 * @param mask - The mask to query.
 * @param name - The node/bone or individual morph target name to test.
 * @returns True if a target with this name should animate, false if it is masked out.
 */
export function animationGroupMaskRetainsTarget(mask: AnimationGroupMask, name: string): boolean {
    if (mask.disabled) {
        return true;
    }
    return (mask.names.indexOf(name) !== -1) === (mask.mode === AnimationGroupMaskMode.Include);
}

/** Resolve node skip flags for TRS/pointer channels and return the packed morph sample merger. */
function resolveAnimationMask(
    mask: AnimationGroupMask,
    nodeNames: readonly (string | undefined)[],
    out: Uint8Array,
    numNodes: number,
    morphBindings: readonly MorphBinding[]
): (binding: MorphBinding, sample: Float32Array, firstBinding: boolean) => boolean {
    for (let i = 0; i < numNodes; i++) {
        out[i] = animationGroupMaskRetainsTarget(mask, nodeNames[i] ?? "") ? 0 : 1;
    }
    const retained = new Map<MorphBinding, number[]>();
    let maxTargets = 0;
    for (const binding of morphBindings) {
        const nodeListed = mask.names.includes(nodeNames[binding.nodeIdx] ?? "");
        const targetNames = binding.runtimeMorphTargets?.names;
        const indices: number[] = [];
        for (let i = 0; i < binding.targetCount; i++) {
            const name = targetNames?.[i];
            const listed = nodeListed || (name !== undefined && mask.names.includes(name));
            if (listed === (mask.mode === AnimationGroupMaskMode.Include)) {
                indices.push(i);
            }
        }
        retained.set(binding, indices);
        maxTargets = Math.max(maxTargets, binding.targetCount);
    }
    const original = new F32(maxTargets);
    return (binding, sample, firstBinding) => {
        if (firstBinding) {
            for (let i = 0; i < binding.targetCount; i++) {
                original[i] = sample[i]!;
            }
        }
        const indices = retained.get(binding)!;
        if (indices.length === 0) {
            return false;
        }
        sample.set(binding.weights);
        for (const index of indices) {
            sample[index] = original[index]!;
        }
        return true;
    };
}

/**
 * Create an {@link AnimationGroupMask}.
 * @param names - Target names listed by the mask (copied). Defaults to empty.
 * @param mode - Include (only listed names animate) or Exclude (all but listed names animate).
 *               Defaults to {@link AnimationGroupMaskMode.Include}.
 * @returns A new mask. Assign it to `animationGroup.mask`.
 */
export function createAnimationGroupMask(names: string[] = [], mode: AnimationGroupMaskMode = AnimationGroupMaskMode.Include): AnimationGroupMask {
    // Activate the controller's masking path the first time any mask is created. Scenes
    // that never call this keep the resolver null, so the masking branch tree-shakes.
    _installAnimationMaskResolver(resolveAnimationMask);
    return { mode, names: names.slice(), disabled: false };
}

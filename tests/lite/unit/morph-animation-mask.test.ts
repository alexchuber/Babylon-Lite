import { describe, expect, it, vi } from "vitest";

import { createAnimationGroups } from "../../../packages/babylon-lite/src/animation/animation-group";
import { createAnimationGroupMask, AnimationGroupMaskMode } from "../../../packages/babylon-lite/src/animation/animation-group-mask";
import { createAnimationManager, updateAnimationManager } from "../../../packages/babylon-lite/src/animation/animation-manager";
import { addAnimationGroup } from "../../../packages/babylon-lite/src/animation/animation-group-task";
import { PATH_WEIGHTS } from "../../../packages/babylon-lite/src/animation/types";
import type { GltfAnimationData, MorphBinding, MorphTargetData } from "../../../packages/babylon-lite/src/animation/types";
import type { EngineContext } from "../../../packages/babylon-lite/src/engine/engine";

function fixture(nodeName?: string, primitiveNames = [["browDown", "browStraight"]]) {
    const bindings: MorphBinding[] = primitiveNames.map((names) => {
        const weights = new Float32Array([0.25, 0.75]);
        const morph = { names, count: 2, weights, weightsBuffer: {} } as unknown as MorphTargetData;
        return { nodeIdx: 0, targetCount: 2, weights, weightsBuffer: morph.weightsBuffer, runtimeMorphTargets: morph };
    });
    const data: GltfAnimationData = {
        clips: [
            {
                name: "expression",
                duration: 1,
                channels: [{ nodeIdx: 0, samplerIdx: 0, path: PATH_WEIGHTS }],
                samplers: [{ input: new Float32Array([0, 1]), output: new Float32Array([0, 0, 1, 1]), interpolation: 0 }],
            },
        ],
        nodes: [{ parentIdx: -1, tx: 0, ty: 0, tz: 0, rx: 0, ry: 0, rz: 0, rw: 1, sx: 1, sy: 1, sz: 1 }],
        skeletons: [],
        morphBindings: bindings,
        nodeTargets: [],
        excludedNodeIndices: new Set(),
        nodeNames: [nodeName],
    };
    const writeBuffer = vi.fn();
    const engine = { _device: { queue: { writeBuffer } } } as unknown as EngineContext;
    const [group] = createAnimationGroups(data);
    const manager = createAnimationManager({ engine });
    addAnimationGroup(manager, group!);
    return { group: group!, manager, weights: bindings[0]!.weights, bindings, writeBuffer };
}

describe("morph target animation masks", () => {
    it("animates one named weight on an unnamed source node and preserves the other weight", () => {
        const { group, manager, weights, writeBuffer } = fixture();
        group.mask = createAnimationGroupMask(["browDown"]);
        updateAnimationManager(manager, 500);
        expect(Array.from(weights)).toEqual([0.5, 0.75]);
        const upload = writeBuffer.mock.calls.at(-1)!;
        expect(Array.from(new Float32Array(upload[2], upload[3], 2))).toEqual([0.5, 0.75]);
    });

    it("keeps node aliases and supports exclusion, disabled masks, and replacement names", () => {
        const { group, manager, weights, writeBuffer } = fixture("face");
        const mask = createAnimationGroupMask(["face"]);
        group.mask = mask;
        updateAnimationManager(manager, 250);
        expect(Array.from(weights)).toEqual([0.25, 0.25]);

        mask.mode = AnimationGroupMaskMode.Exclude;
        updateAnimationManager(manager, 250);
        expect(Array.from(weights)).toEqual([0.25, 0.25]);
        expect(writeBuffer).toHaveBeenCalledTimes(1);

        mask.names = ["browDown"];
        updateAnimationManager(manager, 250);
        expect(Array.from(weights)).toEqual([0.25, 0.75]);

        mask.disabled = true;
        updateAnimationManager(manager, 125);
        expect(Array.from(weights)).toEqual([0.875, 0.875]);
    });

    it("resolves morph names independently for each primitive binding", () => {
        const { group, manager, bindings } = fixture(undefined, [
            ["browDown", "browStraight"],
            ["browStraight", "browDown"],
        ]);
        group.mask = createAnimationGroupMask(["browDown"]);
        updateAnimationManager(manager, 500);
        expect(Array.from(bindings[0]!.weights)).toEqual([0.5, 0.75]);
        expect(Array.from(bindings[1]!.weights)).toEqual([0.25, 0.5]);
    });

    it("keeps the original sample when the first primitive is fully masked out", () => {
        const { group, manager, bindings, writeBuffer } = fixture(undefined, [
            ["other", "another"],
            ["browStraight", "browDown"],
        ]);
        group.mask = createAnimationGroupMask(["browDown"]);
        updateAnimationManager(manager, 500);
        expect(Array.from(bindings[0]!.weights)).toEqual([0.25, 0.75]);
        expect(Array.from(bindings[1]!.weights)).toEqual([0.25, 0.5]);
        expect(writeBuffer).toHaveBeenCalledTimes(1);
    });
});

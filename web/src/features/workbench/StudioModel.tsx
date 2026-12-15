import { memo } from "react";
import {
  DeviceHousing,
  type Camera,
  type Housing,
} from "../../foundation/DeviceHousing";
import { ContainerModel } from "../../foundation/ContainerModel";
import { housingSize } from "./AssetModels";
import { EquipmentSurfaces } from "./EquipmentSurfaces";

const rack: Housing[] = [
  { w: 68.4, d: 42.8, h: 2.6, z: 0, corner: 1, lip: 0.25, finish: "shoe" },
  ...[0, 1, 2].map((n): Housing => ({
    ...housingSize.vm,
    h: 12.25,
    z: 2.25 + 12.75 * n,
    corner: 0.95,
    lip: 0.34,
    finish: n === 2 ? "steel" : "rack",
    skin: {
      front: n === 2 ? "controller" : "compute",
      back: "rear",
      side: n === 2 ? "alloyPanel" : "graphitePanel",
      top: n === 2 ? "cover" : undefined,
    },
  })),
];
export const StudioModel = memo(function StudioModel({
  id,
  camera,
  kind,
}: {
  id: string;
  camera: Camera;
  kind: "container" | "vm";
}) {
  return (
    <g data-craft={kind}>
      {kind === "container" ? (
        <ContainerModel camera={camera} />
      ) : (
        <>
          <defs>
            <EquipmentSurfaces id={id} />
          </defs>
          <DeviceHousing id={id} camera={camera} parts={rack} />
        </>
      )}
    </g>
  );
});

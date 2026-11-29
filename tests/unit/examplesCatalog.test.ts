import { describe, expect, it } from 'bun:test';
import { EXAMPLE_PROJECTS } from '../../src/core/examplesCatalog';
import {
  distanceToSegment,
  getRenderPointsForArrow,
  getSegmentsFromPoints,
  isOrthogonal,
  pointsToSvgPath,
} from '../../src/core/geometry';
import { runIDEF0Linter } from '../../src/core/linter';
import { EditorStore } from '../../src/core/store';
import { Side } from '../../src/types/idef0';

const FRAME = { left: 30, top: 40, right: 1580, bottom: 865 };
const OUTWARD = { left: -1, top: -1, right: 1, bottom: 1 };

function normalAxis(side: Side): 'x' | 'y' {
  return side === 'left' || side === 'right' ? 'x' : 'y';
}

describe('Встроенные примеры', () => {
  for (const { id, project } of EXAMPLE_PROJECTS) {
    it(`${id} содержит связные маршруты без ошибок линтера`, () => {
      const store = new EditorStore();
      expect(store.importProject(structuredClone(project))).toBe(true);

      for (const diagram of store.state.project.diagrams) {
        expect(diagram.arrows.length, diagram.id).toBeGreaterThan(0);
        const issues = runIDEF0Linter(store.state.project, diagram.id)
          .filter(issue => issue.severity === 'error' || issue.ruleId === 'FR-LINT-07');
        expect(issues, diagram.id).toEqual([]);

        for (const arrow of diagram.arrows) {
          const location = `${diagram.id}/${arrow.id}`;
          expect(arrow.points.length, location).toBeGreaterThanOrEqual(2);
          for (const [index, point] of arrow.points.entries()) {
            expect(Number.isFinite(point.x) && Number.isFinite(point.y), location).toBe(true);
            if (index === 0) continue;
            expect(point, location).not.toEqual(arrow.points[index - 1]);
            expect(isOrthogonal(point, arrow.points[index - 1]), location).toBe(true);
          }

          const renderPoints = getRenderPointsForArrow(arrow, diagram.junctions, diagram.arrows);
          const path = pointsToSvgPath(renderPoints);
          expect(path, location).toMatch(/^M [\d.]+,[\d.]+ L /);
          expect(path, location).not.toMatch(/NaN|Infinity/);

          for (const end of ['source', 'target'] as const) {
            const port = arrow[end];
            const routeIndex = end === 'source' ? 0 : -1;
            expect(port.point, location).toEqual(arrow.points.at(routeIndex));
            if (port.type === 'junction') {
              const junction = diagram.junctions.find(j => j.id === port.id)!;
              expect(junction, location).toBeDefined();
              expect(junction.type, location).toBe(end === 'source' ? 'branch' : 'merge');
              expect(junction.childArrowIds, location).toContain(arrow.id);
              expect(junction.point, location).toEqual(port.point);
              const trunk = diagram.arrows.find(other => other.id === junction.parentArrowId)!;
              expect(trunk, location).toBeDefined();
              expect(trunk.id, location).not.toBe(arrow.id);
              const trunkSegments = getSegmentsFromPoints(trunk.points);
              expect(trunkSegments.some(segment => distanceToSegment(port.point, segment).dist === 0), location)
                .toBe(true);
              expect(trunkSegments.some(segment => distanceToSegment(renderPoints.at(routeIndex)!, segment).dist === 0), location)
                .toBe(true);
              continue;
            }

            expect(['block', 'border'], location).toContain(port.type);
            const side = port.side!;
            expect(side, location).toBeDefined();
            const normal = normalAxis(side);
            const lateral = normal === 'x' ? 'y' : 'x';
            const next = arrow.points.at(end === 'source' ? 1 : -2)!;
            expect(next[lateral], location).toBe(port.point[lateral]);
            expect(Math.sign(next[normal] - port.point[normal]), location)
              .toBe(OUTWARD[side] * (port.type === 'border' ? -1 : 1));
            if (port.type === 'border') {
              expect(port.point[normal], location).toBe(FRAME[side]);
            } else {
              const block = diagram.blocks.find(other => other.id === port.id)!;
              expect(block, location).toBeDefined();
              const size = normal === 'x' ? block.width : block.height;
              const edge = block[normal] + (OUTWARD[side] === 1 ? size : 0);
              expect(port.point[normal], location).toBe(edge);
              expect(port.point[lateral], location).toBeGreaterThan(block[lateral]);
              expect(port.point[lateral], location)
                .toBeLessThan(block[lateral] + (lateral === 'x' ? block.width : block.height));
            }
          }
        }
      }
    });
  }
});

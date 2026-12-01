import { describe, expect, it } from "vitest";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import { buildPoseShareUrl } from "../src/core/poseQrCodec.js";
import { generateQrMatrix } from "../src/core/qrMatrixGenerator.js";
import {
  buildInterleavedCodewords,
  computeVersionBits,
  getQrVersionSpec
} from "../src/core/qrReedSolomon.js";

/**
 * Проверяет 7×7 finder pattern в указанном левом верхнем углу матрицы.
 * @param {boolean[][]} modules
 * @param {number} top
 * @param {number} left
 */
function expectFinderPattern(modules, top, left) {
  for (let dy = 0; dy < 7; dy += 1) {
    for (let dx = 0; dx < 7; dx += 1) {
      const onBorder = dy === 0 || dy === 6 || dx === 0 || dx === 6;
      const inCenter = dy >= 2 && dy <= 4 && dx >= 2 && dx <= 4;
      expect(modules[top + dy][left + dx]).toBe(onBorder || inCenter);
    }
  }
}

describe("4.1 qrMatrixGenerator & qrReedSolomon (offline ISO/IEC 18004)", () => {
  it("генерирует валидную матрицу 21 + 4*(v-1), quietZone=4 и 3 finder patterns", () => {
    const qr = generateQrMatrix("https://pozy.app/");
    expect(qr.version).toBe(1);
    expect(qr.size).toBe(21);
    expect(qr.quietZone).toBe(4);
    expect(qr.modules).toHaveLength(21);
    expect(qr.modules[0]).toHaveLength(21);

    expectFinderPattern(qr.modules, 0, 0);
    expectFinderPattern(qr.modules, 0, qr.size - 7);
    expectFinderPattern(qr.modules, qr.size - 7, 0);
  });

  it("корректно записывает 18-битный Version Information для версий >= 7 (v12–13)", () => {
    const payload = "https://pozy.app/#pose=" + "A".repeat(330);
    const qr = generateQrMatrix(payload, { ecLevel: "L" });
    expect(qr.version).toBeGreaterThanOrEqual(12);
    expect(qr.size).toBe(21 + 4 * (qr.version - 1));

    const expectedBits = computeVersionBits(qr.version);
    for (let i = 0; i < 18; i += 1) {
      const expectedBit = Boolean((expectedBits >>> i) & 1);
      const a = Math.floor(i / 3);
      const b = qr.size - 11 + (i % 3);
      expect(qr.modules[a][b]).toBe(expectedBit);
      expect(qr.modules[b][a]).toBe(expectedBit);
    }
  });

  it("корректно чередует Group 1 + Group 2 блоки Reed-Solomon на версии 12 (EC L)", () => {
    const spec = getQrVersionSpec(12, "L");
    expect(spec.g1Blocks).toBe(2);
    expect(spec.g1DataCw).toBe(92);
    expect(spec.g2Blocks).toBe(2);
    expect(spec.g2DataCw).toBe(93);

    const data = new Uint8Array(spec.totalDataCw);
    for (let i = 0; i < data.length; i += 1) data[i] = i & 0xff;

    const interleaved = buildInterleavedCodewords(data, spec);
    expect(interleaved.length).toBe(spec.totalDataCw + 4 * spec.ecCodewordsPerBlock);

    // Первый байт каждого из 4 блоков: offset 0, 92, 184, 277
    expect(interleaved[0]).toBe(data[0]);
    expect(interleaved[1]).toBe(data[92]);
    expect(interleaved[2]).toBe(data[184]);
    expect(interleaved[3]).toBe(data[277]);

    // Последний (93-й) байт присутствует только у 2 блоков Group 2: offset 276 и 369
    expect(interleaved[spec.totalDataCw - 2]).toBe(data[276]);
    expect(interleaved[spec.totalDataCw - 1]).toBe(data[369]);
  });

  it("генерирует QR для реальной ссылки buildPoseShareUrl (~310–390 символов)", () => {
    const skel = createDefaultSkeleton();
    const url = buildPoseShareUrl(
      {
        id: "real-pose",
        name: "Профиль у окна",
        source: "custom",
        category: "portrait",
        framing: "waist",
        imageDataUrl: "",
        aspect: 0.75,
        landmarks: skel,
        autoLandmarks: skel,
        autoDetected: true,
        createdAt: 1000
      },
      "https://pozy.app/"
    );

    const qr = generateQrMatrix(url, { ecLevel: "L" });
    expect(qr.version).toBeGreaterThanOrEqual(10);
    expect(qr.version).toBeLessThanOrEqual(14);
    expect(qr.size).toBe(21 + 4 * (qr.version - 1));
    expectFinderPattern(qr.modules, 0, 0);
    expectFinderPattern(qr.modules, 0, qr.size - 7);
    expectFinderPattern(qr.modules, qr.size - 7, 0);
  });
});

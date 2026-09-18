import { test } from "node:test";
import assert from "node:assert/strict";
import {
  contrastingInk,
  contrastRatio,
  coverArtwork,
  coverBackground,
  coverStyle,
} from "../shared/covers.js";

test("cover ink maintains at least 4.5:1 contrast across background colors", () => {
  for (let r = 0; r <= 255; r += 17) {
    for (let g = 0; g <= 255; g += 17) {
      for (let b = 0; b <= 255; b += 17) {
        const background =
          "#" + [r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("");
        assert.ok(
          contrastRatio(background, contrastingInk(background)) >= 4.5,
          background,
        );
      }
    }
  }
});

test("background and art compose independently while legacy covers still resolve", () => {
  const legacy = { coverId: "rings", image: "", accent: "#214d42" };
  assert.equal(coverArtwork(legacy), "rings");
  assert.equal(coverBackground(legacy), "#f5f3f0");
  const custom = { ...legacy, coverBackground: "#000000", coverArt: "flowers" };
  assert.equal(coverArtwork(custom), "flowers");
  assert.deepEqual(coverStyle(custom), {
    "--cover-bg": "#000000",
    "--cover-fg": "#ffffff",
  });
  assert.equal(coverArtwork({ ...custom, coverArt: "none" }), "none");
  assert.equal(
    coverArtwork({ ...custom, image: "/images/wedding.jpg" }),
    "none",
  );
});

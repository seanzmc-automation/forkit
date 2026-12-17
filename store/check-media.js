#!/usr/bin/env node
/* global __dirname */
// Read-only local check for the 1.0.9 handoff. CI has no private previews.
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
process.env.STORE_COPYRIGHT ||= "Local media check";
const { screenshots, previews } = require("../store.config.js").apple.info["en-US"];
const root = path.dirname(__dirname);
const displays = {
  IPHONE_67: [1320, 2868],
  IPHONE_61: [1206, 2622],
  IPHONE_DUO: [1398, 2034],
  IPAD_PRO_3GEN_129: [2064, 2752],
};
const errors = [];

function inspect(file, [width, height], video = false) {
  const full = path.join(root, file);
  if (!fs.existsSync(full)) return errors.push(`${file} is missing`);
  try {
    const args = ["-v", "error", "-show_streams", "-of", "json", full];
    const { streams } = JSON.parse(execFileSync("ffprobe", args, { encoding: "utf8" }));
    const picture = streams.find(s => s.codec_type === "video");
    if (picture?.width !== width || picture.height !== height)
      errors.push(`${file} should be ${width} × ${height}`);
    if (!video) {
      if (picture?.codec_name !== "png" || picture.pix_fmt !== "rgb24")
        errors.push(`${file} should be an opaque RGB PNG`);
      return;
    }
    if (picture?.codec_name !== "h264" || picture.avg_frame_rate !== "30/1" ||
        Number(picture.duration) !== 26 || Number(picture.nb_frames) !== 780)
      errors.push(`${file} should be the 26-second H.264 cut at 30 fps`);
    if (!streams.some(s => s.codec_name === "aac" && s.channels === 2 && s.sample_rate === "48000"))
      errors.push(`${file} should have stereo AAC audio at 48 kHz`);
  } catch (error) {
    if (error.code === "ENOENT") throw new Error("Install ffprobe to inspect local media.");
    errors.push(`${file} could not be read by ffprobe`);
  }
}

function gallery(name, files, count, size) {
  if (files.length !== count) errors.push(`${name} has ${files.length} screenshots, expected ${count}`);
  for (const file of files) inspect(file, size);
}

for (const [type, size] of Object.entries(displays)) {
  gallery(type, screenshots["APP_" + type] ?? [], 6, size);
  const preview = previews[type];
  if (!preview?.path) {
    errors.push(`${type} preview missing from store.config.js`);
    continue;
  }
  if (preview.previewFrameTimeCode !== "00:00:04:00")
    errors.push(`${type} should use the four-second poster`);
  inspect(preview.path, type.startsWith("IPAD") ? [1200, 1600] : [886, 1920], true);
}
const play = fs.readdirSync(path.join(__dirname, "screenshots/play"))
  .filter(name => name.endsWith(".png")).map(name => "store/screenshots/play/" + name);
gallery("Google Play", play, 8, [1080, 1920]);
inspect("store/graphics/feature-graphic.png", [1024, 500]);
inspect("store/graphics/play-icon-512.png", [512, 512]);

if (errors.length) {
  for (const error of errors) console.error(error);
  process.exitCode = 1;
} else {
  console.log("Checked 32 screenshots, 2 Play graphics and 4 Apple preview files locally.");
  console.log("Compare the content with the signed build and live inventory before upload.");
}

import React from "react";
import { Ban, Check, Image, Palette } from "lucide-react";
import {
  covers,
  artworkOptions,
  coverArtwork,
  coverBackground,
  coverStyle,
  contrastingInk,
  selectedCover,
} from "../shared/covers.js";
import CoverArt from "./CoverArt.jsx";

export default function CoverPicker({ config, onChange }) {
  const background = coverBackground(config);
  const artwork = coverArtwork(config);
  const photos = covers.filter((cover) => cover.image);
  return (
    <fieldset className="cover-library">
      <legend>Event cover</legend>
      <div className="cover-mode" role="group" aria-label="Cover type">
        <button
          type="button"
          aria-pressed={!config.image}
          onClick={() =>
            onChange({
              coverId: "accent",
              image: "",
              coverBackground: background,
              coverArt: config.coverArt || selectedCover(config)?.art || "none",
            })
          }
        >
          <Palette size={16} /> Color
        </button>
        <button
          type="button"
          aria-pressed={Boolean(config.image)}
          onClick={() => {
            if (!config.image)
              onChange({
                coverId: photos[0].id,
                image: photos[0].image,
                coverBackground: background,
                coverArt: artwork,
              });
          }}
        >
          <Image size={16} /> Photo
        </button>
      </div>
      {config.image ? (
        <div className="cover-options">
          {photos.map((cover) => (
            <label className="cover-option" key={cover.id}>
              <input
                type="radio"
                name="event-cover"
                aria-label={cover.name}
                checked={config.image === cover.image}
                onChange={() =>
                  onChange({ coverId: cover.id, image: cover.image })
                }
              />
              <span className="cover-swatch">
                <img src={cover.image} alt="" loading="lazy" />
              </span>
              <span className="cover-label">{cover.name}</span>
            </label>
          ))}
          {!selectedCover(config) && (
            <label className="cover-option">
              <input type="radio" name="event-cover" checked readOnly />
              <span className="cover-swatch">
                <img src={config.image} alt="" />
              </span>
              <span className="cover-label">Current cover</span>
            </label>
          )}
        </div>
      ) : (
        <>
          <div className="cover-color-control">
            <label htmlFor="cover-background">Background color</label>
            <div className="color-options">
              {[
                "#f1f2ef",
                "#f2e3e7",
                "#e4edf4",
                "#214d42",
                "#743f50",
                "#282828",
              ].map((color) => (
                <button
                  type="button"
                  key={color}
                  className={`swatch ${background === color ? "active" : ""}`}
                  aria-label={`Cover background ${color}`}
                  aria-pressed={background === color}
                  style={{ background: color, color: contrastingInk(color) }}
                  onClick={() => onChange({ coverBackground: color })}
                >
                  {background === color && <Check size={18} />}
                </button>
              ))}
              <input
                id="cover-background"
                className="cover-color-input"
                type="color"
                value={background}
                onChange={(e) => onChange({ coverBackground: e.target.value })}
              />
              <span className="cover-hex">{background.toUpperCase()}</span>
            </div>
          </div>
          <fieldset className="artwork-library">
            <legend>Line art</legend>
            <div className="cover-options artwork-options">
              {artworkOptions.map((art) => {
                const choice = {
                  ...config,
                  coverArt: art.id,
                  coverBackground: background,
                };
                return (
                  <label className="cover-option" key={art.id}>
                    <input
                      type="radio"
                      name="cover-art"
                      aria-label={art.name}
                      checked={artwork === art.id}
                      onChange={() => onChange({ coverArt: art.id })}
                    />
                    <span
                      className="cover-swatch artwork-swatch"
                      style={coverStyle(choice)}
                    >
                      {art.id === "none" ? (
                        <Ban size={22} strokeWidth={1} />
                      ) : (
                        <CoverArt config={choice} />
                      )}
                    </span>
                    <span className="cover-label">{art.name}</span>
                  </label>
                );
              })}
            </div>
          </fieldset>
        </>
      )}
    </fieldset>
  );
}

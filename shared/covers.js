export const covers = [
  { id: "accent", name: "Signature color", image: "" },
  {
    id: "pearl",
    name: "Pearl",
    image: "",
    background: "#f1f2ef",
    foreground: "#293e38",
  },
  {
    id: "rose",
    name: "Rose",
    image: "",
    background: "#f2e3e7",
    foreground: "#593442",
  },
  { id: "reception", name: "The reception", image: "/images/wedding.jpg" },
  {
    id: "tables",
    name: "Table for everyone",
    image: "/images/garden-wedding.jpg",
  },
  { id: "garden", name: "Garden ceremony", image: "/images/reception.jpg" },
  {
    id: "flowers",
    name: "Botanical lines",
    image: "",
    art: "flowers",
    background: "#f4f6f2",
    foreground: "#294c40",
  },
  {
    id: "rings",
    name: "Wedding rings",
    image: "",
    art: "rings",
    background: "#f5f3f0",
    foreground: "#51483f",
  },
  {
    id: "champagne",
    name: "A toast",
    image: "",
    art: "champagne",
    background: "#f8f0f2",
    foreground: "#673e4c",
  },
  {
    id: "border",
    name: "The invitation",
    image: "",
    art: "border",
    background: "#f1f4f6",
    foreground: "#374c5a",
  },
];

export function selectedCover(config) {
  return (
    covers.find((cover) => cover.id === config.coverId) ||
    covers.find((cover) => cover.image === (config.image || ""))
  );
}

export function coverStyle(config) {
  if (config.image) return {};
  const background = coverBackground(config);
  return { "--cover-bg": background, "--cover-fg": contrastingInk(background) };
}

export const artworkOptions = [
  { id: "none", name: "None" },
  { id: "flowers", name: "Botanical" },
  { id: "rings", name: "Wedding rings" },
  { id: "champagne", name: "Champagne glasses" },
  { id: "border", name: "Fine border" },
];

export function coverBackground(config) {
  const color =
    config.coverBackground ||
    selectedCover(config)?.background ||
    config.accent;
  return /^#[0-9a-f]{6}$/i.test(color || "") ? color : "#f1f2ef";
}

export function coverArtwork(config) {
  return config.image
    ? "none"
    : config.coverArt || selectedCover(config)?.art || "none";
}

function luminance(hex) {
  const rgb = [1, 3, 5].map((offset) => {
    const value = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
}

export function contrastRatio(first, second) {
  const values = [luminance(first), luminance(second)].sort((a, b) => a - b);
  return (values[1] + 0.05) / (values[0] + 0.05);
}

export function contrastingInk(background) {
  if (contrastRatio(background, "#17251e") >= 4.5) return "#17251e";
  return contrastRatio(background, "#ffffff") >=
    contrastRatio(background, "#000000")
    ? "#ffffff"
    : "#000000";
}

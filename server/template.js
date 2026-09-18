export const questions = [
  [
    "Where did {partner1} and {partner2} first meet?",
    [
      "At a mutual friend's party",
      "At university",
      "At work",
      "On a dating app",
    ],
    0,
  ],
  [
    "Who made the first move?",
    ["{partner1}", "{partner2}", "It was mutual", "Their friends did"],
    0,
  ],
  [
    "Where was their first date?",
    [
      "A coffee shop",
      "An Italian restaurant",
      "A concert",
      "A walk in the park",
    ],
    1,
  ],
  [
    "What is their favorite thing to cook together?",
    ["Homemade pizza", "Sunday pancakes", "Fresh pasta", "Tacos"],
    2,
  ],
  [
    "Where did they get engaged?",
    ["At the beach", "In their living room", "On a mountain hike", "In Paris"],
    2,
  ],
  [
    "Who is most likely to be late?",
    ["{partner1}", "{partner2}", "Both of them", "Neither of them"],
    1,
  ],
  [
    "What is their go-to movie night snack?",
    ["Popcorn", "Ice cream", "Cheese and crackers", "Chocolate"],
    0,
  ],
  [
    "What was their first trip together?",
    ["New York", "Portugal", "A weekend camping", "Italy"],
    1,
  ],
  [
    "Who is the better dancer?",
    [
      "{partner1}",
      "{partner2}",
      "Both are incredible",
      "We will find out tonight",
    ],
    3,
  ],
  [
    "Where are they going on their honeymoon?",
    ["Japan", "Greece", "Costa Rica", "New Zealand"],
    1,
  ],
].map(([prompt, options, correct], i) => ({
  id: `q${i + 1}`,
  prompt,
  options,
  correct,
}));

export function template(partnerNames = ["Emma", "James"]) {
  const personalize = (text) =>
    text.replace(
      /\{partner([12])\}/g,
      (_, index) => partnerNames[Number(index) - 1],
    );
  return {
    name: partnerNames.join(" & "),
    partnerNames: [...partnerNames],
    date: "2026-10-17",
    venue: "The Glasshouse, Hudson Valley",
    welcome:
      "A toast to love. A little friendly competition. How well do you know the happy couple?",
    closing:
      "Thanks for being part of our favorite day. Now, back to the celebration!",
    accent: "#214d42",
    theme: "garden",
    image: "/images/wedding.jpg",
    gameType: "trivia",
    guestbookEnabled: false,
    questions: questions.map((q) => ({
      ...q,
      prompt: personalize(q.prompt),
      options: q.options.map(personalize),
    })),
  };
}

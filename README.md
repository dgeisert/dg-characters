# Story Machine characters

Low-poly people for three.js games. You get characters you can shape and dress, faces that talk and show feeling, and
a library of animations for them, all drawn in code with no model files to load.

**Try it live: https://dgeisert.github.io/dg-characters/**

Nothing to install. Make a character, hear one talk, and watch every animation in your browser.

## What's in the package

- **People.** Bodies with shape sliders, clothes, hair, beards, hats and jewellery. Humans, plus what fantasy folk
  need: ears, tails, wings and armour.
- **Faces and speech.** Expressions, moods that keep a face alive, eyes that look at things, and lip-sync from a
  recording, text, the browser's voice, a microphone or a text-to-speech service.
- **Animation.** 150 clips with the props they use: walking and running, gestures, street life, music, work, fights
  and driving. Clips blend, layer (smoke a cigar while walking) and keep feet planted on uneven ground.
- **Swords, bows and spells.** 56 more clips for fantasy RPGs, with the weapons, shields and spell effects. You
  switch them on when you want them.
- **Crowds.** A merge step and levels of detail so many people can be on screen at once.
- **Pages.** A character creator, talking heads, a mood board, an animation gallery and art styles. These are the
  live site, and they are also in this repo: double-click `index.html`.

## Getting started

You need a three.js game (or an empty folder for a new one) and git.

1. Open your game's folder in an AI coding tool such as Claude Code.
2. Ask it:

   > Add https://github.com/dgeisert/dg-characters as a git submodule at `lib/characters`, read its `Agent.md`,
   > then put a walking character in my scene.

3. Design a character in the [character creator](https://dgeisert.github.io/dg-characters/pages/creator.html),
   press **Copy code**, and paste the line to your coding tool.

That's it. From there, ask for what you want in plain words ("make her wave", "give the guard a sword and shield",
"have him say this line") and point the tool at the live pages for what is possible.

## Where things are

| | |
|---|---|
| `Agent.md` | Everything technical: setup, the API, what a game plugs in, and how to change the package. Written for your coding tool. |
| `LICENSE` | MIT: use it in anything, commercial or not, and keep the copyright notice. |
| `CHANGELOG.md` | What changed in each version, and anything that breaks older code. |
| `index.html`, `pages/` | The demo pages. They open with a double-click, no server needed. |
| `src/` | The package itself. |
| `examples/`, `pages-src/`, `tools/` | Small examples, the demo pages' sources, and the checks. |

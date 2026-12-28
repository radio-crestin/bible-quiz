---
name: bible-quiz
description: Make or change a live Bible quiz in Romanian and English, saved in the person's account at concurs.versete-biblice.ro or as a JSON file to import. Use when someone wants Bible quiz questions, a quiz for a church, a youth group or Sunday school, or wants a quiz translated, extended or fixed.
---

# Bible Quiz

A quiz is a list of slides. People see each question on a projector and answer on their phones.

## Make one
1. Know the theme, who it is for (children, teenagers, adults) and how many questions. Not said: 10 questions, for everyone.
2. Write the slides as below. Check every answer against its Bible verse before you use it. Leave out what depends on a translation or on one church's teaching.
3. Save it with `create_quiz`. The answer has a link and a list of `problems`: fix those with `update_quiz`.
4. Give the person the link. They press Start there.

Changing one: `list_quizzes`, then `get_quiz`, change it, `update_quiz` with the same `version`. Only new slides at the end: `add_slides`. Never `delete_quiz` unless they asked for exactly that.

No connection to the site: write the same JSON to a `.json` file. The person brings it in with **Import** in the panel. Import also takes Excel (`.xlsx`) and CSV tables with one question on each row; the window there has a sample of each to start from.

## The JSON
```json
{
  "format": "bible-quiz/1",
  "title": { "ro": "Moise", "en": "Moses" },
  "description": { "ro": "Din Egipt până în pustiu.", "en": "From Egypt to the desert." },
  "autoAdvance": true,
  "slides": [
    { "type": "info", "text": { "ro": "Bine ați venit!", "en": "Welcome!" }, "body": { "ro": "10 întrebări", "en": "10 questions" } },
    {
      "type": "question",
      "text": { "ro": "Cine a fost fratele lui Moise?", "en": "Who was Moses’ brother?" },
      "showText": true,
      "options": [
        { "text": { "ro": "Aaron", "en": "Aaron" }, "correct": true },
        { "text": { "ro": "Caleb", "en": "Caleb" }, "correct": false },
        { "text": { "ro": "Iosua", "en": "Joshua" }, "correct": false },
        { "text": { "ro": "Core", "en": "Korah" }, "correct": false }
      ],
      "seconds": 20,
      "points": 1000,
      "reference": { "ro": "Exodul 7:1", "en": "Exodus 7:1" }
    }
  ]
}
```
- `autoAdvance: false`: the host presses for each step. Left out or `true`, the game goes from Start to the podium by itself, and the host can pause it.
- `id`: the site gives each question its own, the same in every quiz that has it. When you change a quiz, send it back as it was; leave it out of a new question.
- `showText: false`: the screens show only the options, and the host reads the question aloud.
- `options`: 2 to 4, at least one `correct`. With more than one, a player must pick all of them, so say so in the question.
- `seconds`: 5 to 240. `points`: the most a right answer can earn, 0 to 5000. 1000 is the usual; a hard question deserves 2000 or 3000, and players see it before they answer.

## Write it well
- Short: a question under 95 characters, an option under 28. It is read from far away.
- Wrong options are real people, places or things of the same kind, and surely wrong. Vary the place of the right one.
- Both languages, each as a native speaker says it. Romanian with ă â î ș ț, and names as in the Cornilescu Bible: Isus, Ioan, Moise, Faptele Apostolilor.
- Easy questions first, hard ones last, and worth more.

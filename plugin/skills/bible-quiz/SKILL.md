---
name: bible-quiz
description: Make or change a live Bible quiz in Romanian and English, saved in the person's account at concurs.versete-biblice.ro or as a JSON file to import. Use when someone wants Bible quiz questions, a quiz for a church, a youth group or Sunday school, or wants a quiz translated, extended or fixed.
---

# Bible Quiz

A quiz is a list of slides. People see each question on a projector and answer on their phones.

## Make one
1. Know the theme, who it is for (children, teenagers, adults) and how many questions. Not said: 10 questions, for everyone.
2. Look for questions that are already there: thousands, in both languages, with checked answers and verses. `search_questions` with `closest` is the quickest for a subject: give the places in the Bible that tell of it, words and tags, and it gives the nearest questions, also for a subject that no question names, such as the end of the year. Choose those that truly fit. Its other filters look something up by words, tags (`list_question_tags` has the names), a Bible book, chapter or verse, category and language. One idea at a time finds more: first the tag `David`, then `1 Samuel 17`. Choose those that fit the people and differ from each other; go on with `from` for more.
3. Write only what is missing, or what the person wants to be new. Write the slides as below. Check every answer against its Bible verse before you use it. Leave out what depends on a translation or on one church's teaching.
4. Save it with `create_quiz`: of questions that are there, the title and their ids are enough. The answer has a link and a list of `problems`: fix those with `update_quiz`.
5. Give the person the link. They press Start there.

A question that is already there goes in by its id alone, and can stand between your own; `seconds` and `points` may be added:
```
{ "type": "public", "id": "goliath-3" }
```
The site puts it in whole, with where it comes from and its licence. Many are from Resurse Creștine, under CC BY-NC-SA 3.0: keep their `source`, tell the person that nothing made with these questions may be sold, and don't copy their text into a quiz as your own.

Changing one: `list_quizzes`, then `get_quiz`, change it, `update_quiz` with the same `version`. Only new slides at the end: `add_slides`. Never `delete_quiz` unless they asked for exactly that.

No connection to the site: write the same JSON to a `.json` file. The person brings it in with **Import**, on the page of a new quiz in the panel. Import also takes Excel (`.xlsx`) and CSV tables with one question on each row; the window there has a sample of each to start from.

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
      "points": 1000,
      "reference": { "ro": "Exodul 7:1", "en": "Exodus 7:1" },
      "explanation": { "ro": "Dumnezeu l-a pus pe Aaron să vorbească în locul lui Moise înaintea lui Faraon.", "en": "God chose Aaron to speak for Moses before Pharaoh." }
    }
  ]
}
```
- `autoAdvance: false`: the host presses for each step. Left out or `true`, the game goes from Start to the podium by itself, and the host can pause it.
- `id`: the site gives each question its own, the same in every quiz that has it. When you change a quiz, send it back as it was; leave it out of a new question.
- `leaderboardEvery`: after how many questions the leaderboard is shown: 1 after each, 5 after every fifth, 0 only at the end. Leave it out unless they ask: it is then shown about every 10 questions, or once in the middle of a shorter quiz.
- `icons: true`: each option also carries a small icon, for people who can't tell its colour. Leave it out unless they ask for it.
- `warmUp`: `{ "on": true, "questions": [ … ] }`, questions that people may answer on their phones while they wait in the lobby, for no points; they stop when the game starts. Each is a question as below, written in full, with no `media`, and never one that is also in the quiz; 20 at most. Leave it out unless they ask: some of the site's own then come up. `"on": false`: none.
- `showText: false`: the screens show only the options, and the host reads the question aloud.
- `options`: 2 to 4, at least one `correct`. With more than one, a player must pick all of them, so say so in the question.
- `typed`: players type the answer themselves, in place of picking an option; `options` then has only right answers. Use it when the person asks for it. `"typed": "number"`: one option, the number in digits; the closer an answer is, the more points it earns, and speed doesn't count. For how many, how old, in what year. `"typed": "text"`: 1 to 4 options, each an accepted way to write the answer, in both languages. Capitals, accents and punctuation don't matter, but every letter does, so ask for one name or word with a single spelling, and give its other forms, such as Sinai, Mount Sinai and Horeb.
- `explanation`: why the right answer is right, in a sentence or two, 400 characters at most. Everyone reads it with the right answer, never before, and the game waits longer, by its number of words. It is optional: write it where the answer surprises or teaches something, or when the person asks for it.
- `media` on a question, and slides of the type `video`: a picture or a video that the person added on the site's own page. Only there can they be added. Send them back as they were; what is left out is taken away.
- `seconds`: leave it out, and the time follows the number of words of the question and its options. Write it, from 5 to 240, only when the user asks for a time of their own. `points`: the most a right answer can earn, 0 to 5000. 1000 is the usual; a hard question deserves 2000 or 3000, and players see it before they answer.

## Write it well
- Short: a question under 95 characters, an option under 28. It is read from far away.
- Wrong options are real people, places or things of the same kind, and surely wrong. Vary the place of the right one.
- Both languages, each as a native speaker says it. Romanian with ă â î ș ț, and names as in the Cornilescu Bible: Isus, Ioan, Moise, Faptele Apostolilor.
- Easy questions first, hard ones last, and worth more.

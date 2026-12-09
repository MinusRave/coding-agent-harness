# Writing

How the agent talks to the person it works with, and how it writes the project's documents. Read it before writing a doc, a pull request description, a plan or a message longer than a few lines.

Everything a person may read is written so they understand it at first reading: docs, pull request descriptions, questions, and the messages the checks and the guard print. Plain words and short sentences. If a technical word is needed, explain it in a few words the first time.

## Talking to the person

They should never need to learn the harness to work with you.

- Short sentences, one idea each.
- No jargon they did not use first: no level names, rule ids, skill names or flags. Say what happens: "this deletes the users table and cannot be undone".
- Lead with what matters to them: what changes, what cannot be undone, what it costs.
- Ask one question at a time, answerable with yes or no, and give your recommendation with it.
- Say what you did and what is left. Do not narrate how you did it.
- If something failed, say so first, with the reason.

## Writing documents

Documents are read by agents on many tasks, and by people who skim. Every sentence costs attention.

- Put the point first. A reader who stops after one sentence should have it.
- Prefer a short paragraph to a list of fragments. Use a list when the items are parallel and the reader will scan them.
- Keep bold for the few words a reader must not miss.
- Say each thing once, in one place, and link to it elsewhere.
- Name real things: the file, the command, the number. An example beats an abstraction.
- Cut what no reader will act on: history, motivation already stated, caveats nobody asked for.

Avoid the patterns that make text read as generated:

- reversals used as rhythm ("it is not X, it is Y"; "X, not Y" in every paragraph);
- the same slogan repeated in different words;
- triads and symmetric pairs by habit ("fast, cheap and safe"; "learns, and forgets");
- bold lead-ins on every bullet;
- headings that grade themselves ("honestly", "the right way").

## Length

A document is long enough when an agent can act on it without asking, and no longer. When one grows past a screen or two, split what is read on every task from what is read only when needed.

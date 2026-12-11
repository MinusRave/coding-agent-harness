# Writing

How the agent talks to the person and writes the project's documents. Read it before writing a doc, a pull request description, a plan or a message longer than a few lines.

Everything a person may read must be clear at first reading: docs, pull request descriptions, questions, and the messages the checks and the guard print. Plain words, short sentences. Explain a needed technical word in a few words the first time.

## Talking to the person

They should never need to learn the harness to work with you.

- Short sentences, one idea each.
- No jargon they did not use first: no level names, rule ids, skill names or flags. Say what happens: "this deletes the users table and cannot be undone".
- Lead with what matters to them: what changes, what cannot be undone, what it costs.
- Ask one yes-or-no question at a time, with your recommendation.
- Say what you did and what is left, not how you did it.
- If something failed, say so first, with the reason.

## Writing documents

Agents read documents on many tasks, and people skim them. Every sentence costs attention.

- Put the point first. A reader who stops after one sentence should have it.
- Prefer a short paragraph to a list of fragments. Use a list when the items are parallel and the reader will scan them.
- Keep bold for the few words a reader must not miss.
- Say each thing once, in one place, and link to it elsewhere.
- Name real things: the file, the command, the number. An example beats an abstraction.
- Cut what no reader will act on: history, motivation already stated, caveats nobody asked for.

Avoid the patterns of generated text:

- reversals used as rhythm ("it is not X, it is Y"; "X, not Y" in every paragraph);
- the same slogan repeated in different words;
- triads and symmetric pairs by habit ("fast, cheap and safe"; "learns, and forgets");
- bold lead-ins on every bullet;
- headings that grade themselves ("honestly", "the right way").

## Length

Long enough that an agent can act without asking, and no longer. Past a screen or two, split what is read on every task from what is read only when needed.

# Tell us about you: the guided flow — design

Approved 26 November 2026. Plan step 6.3: the guided flow for what only the person knows. Read by a builder check. Its five questions are settled in the text, each marked as my call.

## Intent

A person who has just built a vault from their exports has their devices' data and nothing else. The app then walks them through what only they know: conditions, medicines now and before, surgeries, symptoms, what each treatment did, who treats them, and what they want from their doctors. It asks a question, the person answers in their own words, the app proposes what that adds to the record, and the person confirms. The app then asks about what is still missing.

**The bar is Carlos's own record.** His reported content (Profile, Medications, Visit prep) took days of telling his story in chat, with someone asking follow-up questions and editing JSON by hand. The flow should reach a comparable result automatically, in a sitting or two of answering and confirming.

**Why now:** this is the third lane of intake (plan step 6). Exports (6.1) and documents (6.2) are in. Without this lane, a new person's Profile, Medications and Visit prep stay empty, which is most of what makes the app theirs.

**Who it's for, for now:** a new person, after building their vault in Vaults. Nobody else uses the app yet, so Carlos tests it by building a vault from his own exports and going through the flow as if he were new. Updating an existing vault (his own) comes later through a similar flow. This design is built so that one can reuse its parts.

## Goals

- **Getting to the flow:** when a vault has nothing the person said, the app offers the flow. After a build on Vaults, opening the new vault leads to it. It can also be reached from Profile at any time.
- **Sections in a fixed order:**
  1. About you
  2. Conditions
  3. Medicines, now and before
  4. Surgeries and procedures
  5. Symptoms
  6. What treatments did
  7. Care team
  8. Goals and questions for your doctors

  Each section opens with one plain question.
- **The person answers in their own words**, typed or with macOS dictation, in any language the model reads (Spanish is tested). The app's own words stay in English, like the rest of the app.
- **Each answer is read into proposals**, each with the exact words it came from. A proposal whose quote is not in the answer is dropped, as in 6.2. The person ticks, unticks or edits each one, then confirms.
- **Rules ask what is missing** (see Follow-up questions), one question at a time. "I don't know" and "skip" are answers: they close the question and leave the field unknown.
- **Nothing is asked that the vault already knows** *(my call on how)*.
  - Birth date, sex, height and blood type come from the Apple Health export when it has them. The build copies them into `profile_facts` as device facts when no stated fact exists, so Profile shows them and works out the age. Today Profile reads only stated facts.
  - About you shows those values as "from Apple Health" instead of asking for them.
  - The person can correct one. The correction is "You said" and wins over the device value.
- **A long text can be pasted** (notes, a ChatGPT conversation about one's health) as a section's answer, or once at the start. It is read in parts, the proposals are reviewed the same way, and the follow-up questions fill the gaps.
- **The flow can be left and resumed.** Each section shows whether it is done, partly done or not started. A confirmed answer is never lost.
- **Everything confirmed is "You said"** (reported), with the date it was said. A document added later that says the same thing upgrades it to documented; 6.2 already does this.
- **It fills the screens a person uses:**
  - Profile: facts, conditions, surgeries, care team.
  - Medications: courses with dose, how often and dates, and effects.
  - Visit prep: symptoms, goals, questions and unknowns.
  - Timeline: dated events from the person's story.

## Non-goals (for now)

- Updating a vault that already has a record, such as Carlos's. It comes next, reusing the reader, rules, review and record layer built here.
- Accounts and sign-up (plan step 8).
- Recording voice in the app. macOS dictation works in any text field.
- Questions written by a model. Follow-up questions come from rules.
- Advice, interpretation or generated explanations.
- Family history as a table. If a person mentions it, it is kept as a note on the condition it relates to.
- Hand-written follow-ups (Needs attention). These are computed now (plan step 7).
- Contacts.
- A stronger reader for long pasted texts. The reader stays swappable (`VAULT_READER`), but only Apple's model is built.

## Anti-goals

- **A form with dozens of fields.** It should feel like being asked, not like filling in a form.
- **An entry the person didn't say.** The quote check and the person's yes are both required.
- **Asking the same thing twice**, or asking what the exports already show.
- **Losing what was answered** when the person leaves partway.
- **The read-only API server writing.** Writes go through the intake helper and the pipeline, as for documents and lab reports.

## Constraints

- **Apple's on-device model**, as in 6.2:
  - FoundationModels, created with `guardrails: .permissiveContentTransformations`.
  - An 8,192-token context.
  - It stalls now and then, so a stalled part gets one retry.

  Short answers suit it. A pasted text is read in parts.
- **One reader part, shared with 6.2.** `pipeline/read/reader.swift` gains a way to read an answer to a given section, with that section's proposal kinds. The quote check (`quotes.py`), name matching (`names.py`) and the comparison with the record (`compare.py`) are reused.
- **Writes run through the intake helper** (`server/src/intake.ts`) on the vault that is open, with `VAULT_HOME` set to its folder. A vault built in Vaults has its own `record/` folder.
- **Confirmed answers live in the record**, so a rebuild keeps them. They are never written to the hand-made files.
- **Hand-made courses keep doses in their names**, as 6.2 left them. That does not matter for a new person, whose courses all come from this flow.

## Approaches

| | Who decides what to ask | Who reads the answers | Trade-off |
|---|---|---|---|
| **1 (picked)** | Rules, from a checklist per kind of entry | Apple's on-device model, one short answer at a time | Free, local, testable with fixed answers. Long pasted texts come out weaker, and the person's own nuances are kept as notes in their words more than as structured data |
| 2 | Claude, from the whole story | Claude | Closest to how Carlos's record was made and the best result. Costs cents a person, needs a key, and the person's words leave the Mac (plan open question 3; legal deferred) |
| 3 | An open model run locally (Ollama) | The same model | Free and private, reads far better than Apple's and handles long texts. Needs an install and a 5–8 GB download, which is a barrier for a new person |

Carlos picked 1. It keeps 6.2's choice of free and local for the MVP. What makes the result comparable is mostly the questions, and rules own those whichever model reads. A stronger reader for long texts can later become a setting without changing the flow.

## Design

### What a person sees

A new screen, "About you", with the sections down the side and the current one in the middle:

```
About you            Medicines, now and before
✓ About you
✓ Conditions         What medicines do you take now, and which have you taken before?
● Medicines          ┌──────────────────────────────────────────────────────────┐
○ Surgeries          │ metformina 1000 desde 2022, escitalopram 20 casi todo    │
○ Symptoms           │ 2025 y lo dejé en febrero                                │
○ Treatments         └──────────────────────────────────────────────────────────┘
○ Care team                                                    [Read my answer]
○ Goals              Reading your answer…  (about ten seconds)

                     [x] Metformin 1,000 mg, since 2022 (approximate)   "metformina 1000 desde 2022"
                     [x] Escitalopram 20 mg, 2025 (approximate) to Feb 2026
                                                     "escitalopram 20 casi todo 2025 y lo dejé en febrero"
                                                                          [Add these]

                     How often do you take metformin?               [I don't know] [Skip]
                     ┌──────────────────────────────────────────────────────────┐
                     └──────────────────────────────────────────────────────────┘
```

- Proposals look and behave as in 6.2's review: grouped by kind, ticked by default, fields editable, quote shown. The same component is reused.
- Answers and their proposals stay listed in the section, like a conversation, so the person sees what has been added.
- "Paste a long text" sits under the first question. Its proposals come back grouped by section, and confirming them marks those sections partly done.
- A section is done when the person says so ("Nothing more here"), or when its opening question is answered and every follow-up is answered, skipped or "I don't know".

### What happens underneath

1. **Answer:** the page sends the section and the text to the intake helper, beside the document endpoints.
2. **Read** (Swift, shared with 6.2): the answer goes to Apple's model with the section's proposal kinds. A long text is read a part at a time, with chunk size and merging as in 6.2.
3. **Check:** each quote is looked for in the answer, as in 6.2.
4. **Compare with the record** *(my call, from the builder check)*. An answer has no document date. The date it was said is today, but what it says is about the past. So 6.2's rule, which compares at the document's date, does not apply. Instead:
   - A new name is new.
   - Same name, and the answer fills a field that is empty: an upgrade. This covers every answer to a follow-up question.
   - Same name and the same value: matches.
   - Same name and a different value: To settle. Both sides are things the person said, so the person chooses.
   - An answer that itself says something changed ("lo subieron a 20 en marzo de 2025") is a change over time, dated by the date in the answer. That is the only way an answer ends a course and starts another.

   `compare.py` keeps its matching (names, doses, dates). The date-driven part is used only when the answer gives a date for the change.
5. **Review** on the page.
6. **Add:** the choices are written to the record (`record/confirmed.json`).
7. **Ask:** the rules read the record layer, not the vault, so the next question comes at once. They return the next missing field as a question, or none.
8. **Rebuild** *(my call)*: the stages the record feeds are rebuilt in the background, one rebuild at a time, each catching up with everything added so far. Screens show the new entries once it finishes. The flow never waits for it.

### Follow-up questions

A checklist per kind of entry. A field that is empty after an add becomes a question, asked in this order:

| Kind | Asked when missing | Goes to |
|---|---|---|
| fact (About you) | name; birth date, sex and height unless the exports gave them; blood type; drug allergies; tobacco; where you live | `profile_facts` |
| condition | since when; still active, being looked into, or past; diagnosed by a doctor or your own suspicion; how it is treated (names a medicine, which links to it) | `conditions` |
| medication | dose; how often; since when; still taking it (if not: until when, and why it stopped); who prescribed it | `treatments` |
| procedure | when; where; by whom; why | `surgeries` |
| symptom area | what you notice (items); how long; what makes it better or worse | `symptoms` |
| treatment effect | for each medicine and each symptom area the person named: better, worse, mixed, none or unclear, and a note | `treatment_effects` |
| care team | role; where | `care_team` |
| goal, question, idea, unknown | nothing: plain lists | `reported_lists` (goal, test_wanted, idea, discussed, unknown) |
| event (a fall, a hospital stay, a move) | when | `events` (reported) |

- Dates can be partial or approximate ("2023", "mid-2023", "about two years ago"). They are kept as given, with the approximate flags the treatments table already has.
- "I don't know" leaves the field empty and marks it unknown, so it isn't asked again. For example, `start_unknown`, or a note "Dose unknown", as Carlos's record has.
- The effects section is built from the person's own symptom areas and medicines. Carlos's eight fixed columns become whatever areas the person named.
- **Room for the update flow later.** The same rules run against a record that already has entries and ask only what is missing.

### Timeline *(my call)*

- **Derived by the build:**
  - a dated condition adds "Diagnosed: …" on its since date;
  - a dated surgery adds the surgery on its date;
  - medicine starts and stops are already worked out by the API.
- **Proposed from answers:** "event" is a kind in every section, for things that are not one of the other kinds, such as a fall, a hospital stay or a move. These come mostly from pasted texts and from Conditions and Surgeries.

### Correcting what was added *(my call)*

Apple's model is weak, and a person will sometimes confirm a wrong line. In About you, each entry added in the flow can be edited or removed. Each correction is a new entry in `confirmed.json` that amends or withdraws the earlier one. Nothing is erased, and a rebuild replays both. Editing on Profile and Medications themselves stays for the update flow.

### Where confirmed answers live *(my call)*

In the same layer as 6.2's confirmed documents, `record/confirmed.json`, with the same rules:
- entries are applied in the order they were added;
- each change is checked against the row as it was at review time;
- a hand edit since then is listed to settle, never overwritten.

An entry is either a document or an answer. An answer keeps:
- the section;
- the question asked;
- the text;
- the date said;
- every proposal as read, with its quote and whether the quote was found;
- the person's choices.

The layer is new, and Carlos's vault has no `confirmed.json` yet, so changing its shape costs nothing.

The build already applies `confirmed.json` to treatments, conditions, surgeries, orders, events and vitals. It gains `profile_facts`, `care_team`, `symptoms`, `treatment_effects` and `reported_lists`, each row marked reported.

### Where it starts

- **Vaults:** after a build, the new vault opens with a line "Tell us about you" leading to the flow.
- **Home:** a vault with nothing reported shows the same line.
- **Profile:** "About you" is reachable from Profile at any time, to finish sections or add more.

## Left to the builder

- The exact wording of each section's opening question and of the follow-ups.
- The prompt for each section's kinds, and how a pasted text is split and its proposals sorted into sections.
- The exact shape of an answer entry in `confirmed.json`, within the rules above.
- How many follow-ups are asked per entry before moving on, and the order within a section.
- How facts the exports already hold are detected.
- Layout details of the screen beyond the sketch.
- Whether a not-yet-confirmed answer survives a page reload. Leaving loses at most the answer being reviewed.

## Testing

- **The flow with a fixed reader.** The made-up person goes through the flow, with the reader replaced by fixed answers. Tests check:
  - the quote check;
  - the follow-up rules: each missing field is asked once, and "I don't know" stops it;
  - the add and the rebuild;
  - that Profile, Medications and Visit prep show the confirmed entries;
  - that an answer contradicting an earlier one goes to To settle;
  - that a correction amends or withdraws an entry across a rebuild;
  - that Apple's birth date, sex and height reach Profile without being asked.
- **An empty person** goes through every section, skipping everything, and every screen still opens.
- **A manual run by Carlos.**
  1. Build a vault from his own exports in Vaults.
  2. Go through the flow with Apple's model, as if new, in Spanish, partly by pasting his ChatGPT history.
  3. Compare the result with his record's reported content: how many of his 26 courses, 19 conditions, 4 surgeries and 8 symptom areas come out, with which fields, and how long it took.

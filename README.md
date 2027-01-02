# Write

[![Maintainability](https://qlty.sh/gh/sssubscript/projects/write/maintainability.svg)](https://qlty.sh/gh/sssubscript/projects/write)
[![Code Coverage](https://qlty.sh/gh/sssubscript/projects/write/coverage.svg)](https://qlty.sh/gh/sssubscript/projects/write)

Write is a free, open-source, local-first screenwriting app. No account, no server, no lock-in: your script lives in your browser, syncs peer-to-peer when you collaborate, and every edit is cryptographically signed so you always know who wrote what.

Write is a project of **[Subscript](https://subscript.to)** — a home for screenwriters to get their scripts read, reviewed, and into festivals and contests. Write is Subscript's answer to "where do I actually write the thing?" It's free and open source because the tool you draft in shouldn't be a subscription. If you want feedback on a finished draft, a home for your script, or to submit to contests, that's what [subscript.to](https://subscript.to) is for.

The hosted version lives at **[write.subscript.to](https://write.subscript.to)** — open it and start typing, no signup required.

## What it does

- **Local-first**: your project is stored in IndexedDB in your own browser. Nothing is uploaded unless you choose to share it, or click **Get Feedback** on a Subscript-enabled build (see [Get Feedback](#get-feedback)).
- **Peer-to-peer collaboration**: share a link and collaborators sync directly with you over WebRTC ([Yjs](https://yjs.dev/) + [y-webrtc](https://github.com/yjs/y-webrtc)). There's no central server that stores your document. See [Sharing and collaboration](#sharing-and-collaboration) for how a share link works and what it exposes.
- **Signed provenance**: every edit and annotation is signed with a device-local Ed25519 key, so you can always verify who wrote or commented on a passage (see [Notes and annotations](#notes-and-annotations)).
- **No account required**: a self-issued, device-bound identity is created automatically. Give your device a name and start writing.
- **Screenplay-native editing**: scene headings, action, dialogue, and the rest of standard screenplay format, with Final Draft (FDX) import and export (see [Importing and exporting](#importing-and-exporting) for what carries over).

## Writing

In **Write** mode, each paragraph on the page is one screenplay element: Scene heading, Action, Character, Dialogue, Parenthetical, Transition, Shot, General, New act, End of act, or Lyrics. New act and End of act are centered, underlined act breaks in upper case; Lyrics sit at the dialogue indent in italics. You write a script with the keyboard alone:

| Key | What it does |
| --- | --- |
| **Enter** at the end of a paragraph (or in an empty one) | Starts a new element below it. Its type follows from the current one: Scene heading, Transition, and Shot are followed by Action; Character and Parenthetical by Dialogue; Dialogue, Action, General, and Lyrics by Action; New act by Scene heading; End of act by New act. |
| **Enter** at the start of a non-empty paragraph | Inserts a new, empty element above it. Its type is the one that follows the previous element, or the paragraph's own type when it is the first in the script. The caret stays at the start of the original text. |
| **Enter** in the middle of a paragraph, or **Shift+Enter** anywhere | Inserts a line break inside the same element. |
| **Enter** with text selected inside one paragraph | Replaces the selection with a line break, even when the selection reaches the end of the paragraph. For example, selecting the last two characters of `Hello world` and pressing Enter leaves `Hello wor` followed by a line break. A second Enter then starts a new element and leaves that trailing line break in place. |
| **Tab** | Changes the current element's type to the next one in the order Scene heading → Action → Character → Dialogue → Parenthetical → Transition → Shot → General, then back to Scene heading. The caret stays where it was in the text. **Shift+Tab** goes the other way. New act, End of act, and Lyrics are not in this cycle: set them from the menus below. Tab from one of them goes to Scene heading, and Shift+Tab to General. |
| **Backspace** in an empty paragraph | Removes it and moves to the end of the previous paragraph. |
| **Backspace** at the start of a non-empty paragraph | Does nothing: it doesn't join the paragraph to the previous one. To join two paragraphs, press **Delete** at the end of the first. |
| **Delete** in an empty paragraph | Removes it and moves to the next paragraph. |
| **Delete** at the end of a paragraph | Joins the next paragraph onto the end of this one. |
| **Backspace** at the start of a line, or **Delete** at the end of a line, inside a paragraph | Deletes the line break, joining the line to the one above (Backspace) or the next line onto this one (Delete). A paragraph whose only content is a line break counts as non-empty: delete the break first, then Backspace or Delete removes the empty paragraph. |
| **Cmd/Ctrl+Z** | Undo (see [Undo and redo](#undo-and-redo)). |
| **Cmd/Ctrl+Shift+Z** or **Cmd/Ctrl+Y** | Redo. |
| **Cmd/Ctrl+S** | Saves a signed version, labelled "Saved with keyboard shortcut" (see [Saving a version](#saving-a-version)). This also works in Annotate mode. |
| **Cmd/Ctrl+B**, **Cmd/Ctrl+I**, **Cmd/Ctrl+U** | Toggles bold, italic, or underline on the selected text, even across paragraphs. When all of the selected text already has the style, it is removed; otherwise every selected character gets it. The selection stays where it was, and each toggle is one undo step. With nothing selected, they do nothing. On macOS they use Cmd; Ctrl+B there keeps its usual meaning. They do nothing in Annotate mode, in the title field, or while you preview a version. See [Bold, italic, and underline](#bold-italic-and-underline). |

For example, to write a short exchange: type a scene heading and press Enter (Action), type the action and press Enter, press Tab to turn the new Action into a Character, type the name and press Enter (Dialogue), type the line, and press Enter for the next Action.

**＋ Add screenplay element**, below the last paragraph on the last page, adds an Action paragraph at the end of the script.

Two other controls set an element's type:

- **＋ Element** in the toolbar opens a menu of all eleven types: Scene heading, Action, Character, Dialogue, Parenthetical, Transition, Shot, General, New act, End of act, and Lyrics. Choosing one always **appends** a new, empty element of that type at the end of the script, whichever paragraph the caret is in, and puts the caret in it so you can start typing. It is only in Write mode and is disabled while you preview a saved version.
- The **element-type select** in the left margin, shown when you point at a paragraph, changes that paragraph's type in place. Its text and position are kept, and the change can be undone like any other edit. The select is disabled in Annotate mode and while you preview a saved version.

Character, Scene heading, and Transition text is *displayed* in upper case, but it is stored as you typed it, so changing such a paragraph to another type shows its original letter case again.

### Copy, cut, and paste

**Copy** (Cmd/Ctrl+C) puts the selection on the clipboard both as plain text, laid out as on a typed screenplay page, and as styled HTML for pasting into rich-text editors. In the plain text, Character, Parenthetical, Dialogue, and Lyrics are indented, Transitions are right-aligned to a 60-column page, and New act and End of act are centered on it. In both, Character, Scene heading, Transition, New act, and End of act text is in upper case, as the page shows it. The HTML records each element's type, the letter case you typed, and the text's bold, italic, underline, strikeout, and all-caps styles, so Write can recreate the elements as they were when you paste them into a Write script. Rich-text editors show those styles too.

**Paste** (Cmd/Ctrl+V) works only in Write mode. A paste replaces the selection, even one that spans several paragraphs. What happens next depends on where the clipboard came from:

- **Elements copied from Write** (from this script or any other Write script) are recreated with their element types and text styles. Pasted text keeps its own styles: plain text copied from Write stays plain even when pasted inside a bold word. The first pasted element joins the text before the caret, each later one becomes a new element of its own type, and the text after the caret follows the last one. For example, with the caret in the middle of the Scene heading `Alpha| beta`, pasting a Character `MARA` and a Dialogue `Hi.` gives the Scene heading `AlphaMARA` and the Dialogue `Hi. beta`. Pasted at the very end of a non-empty element, several elements all become new elements after it instead.
- **A paste at the start of an element** that leaves it holding only pasted text changes that element's type to the pasted one. For example, pasting a word copied from a Character into an empty Action makes it a Character.
- **Text from other apps**, plain or rich, is pasted as plain text into the current element, keeping its line breaks inside that one element. It takes the styles of the character before the caret, like typed text. It is not split into elements, so a screenplay pasted from a text editor, including Write's own plain-text copy, becomes one long element of the current type. To bring in a whole script with its element types, import an FDX file instead (see [Importing and exporting](#importing-and-exporting)).

**Cut** (Cmd/Ctrl+X) copies the selection like Copy, with its element types and styles, and then removes it. A cut across paragraphs joins them and is one undo step.

Copy, cut, and paste all work across page breaks and on a whole script selected with **Select All** (Cmd/Ctrl+A).

**Notes** are not copied with text. The clipboard holds only the text and its element types, so pasting noted text, even text you just cut, brings back the text without its notes. To get back notes removed by a Cut or a paste, use **Undo**: it restores the removed text with its notes. For what a paste does to notes on the text around it, see [When the text under a note is edited](#when-the-text-under-a-note-is-edited).

Known limitations: undoing one paste of several Write elements takes one undo step per pasted element ([#327](https://github.com/sssubscript/write/issues/327)); and pasting many Write elements at once freezes the page for a time that grows quickly with the number of elements ([#326](https://github.com/sssubscript/write/issues/326)).

### Undo and redo

**Undo** and **Redo** in the toolbar, or **Cmd/Ctrl+Z** and **Cmd/Ctrl+Shift+Z** (or **Cmd/Ctrl+Y**), step back and forward through your changes to the screenplay.

- **What can be undone.** Paragraph text, splitting and joining paragraphs, adding and removing paragraphs, element-type changes (Tab, Shift+Tab, or the element-type select), making and breaking dual dialogue, scene moves, pastes, and notes added or removed in Annotate mode. The title, logline, and genres are not undoable; change them back by hand.
- **How big one step is.** Edits made less than about half a second apart are merged into one step, so a sentence typed without pausing is undone all at once. Pressing Enter, changing an element's type, moving a scene, and adding or removing a paragraph always start a new step. A paste is always one step of its own, however many elements it adds: one undo removes the whole paste, along with any selection it replaced, and one redo puts it back.
- **Write and Annotate modes.** The keyboard shortcuts work only in Write mode. The toolbar **Undo** and **Redo** buttons work in both modes, and in Annotate mode they undo and redo notes as well as text. Both the buttons and the shortcuts are disabled while you preview a version from **History**.
- **Shared drafts.** Undo reverses only your own edits, never a collaborator's. Your history still includes edits you made before you shared the script, so after a collaborator has made changes, repeated undos can still remove text you wrote earlier, even text a collaborator has since edited around.
- **When history is cleared.** Undo history lasts only while the script is open in this tab. It is gone after a reload, and it is cleared when you switch to another script, create a new one, import an FDX file, or use **Edit from here** on a saved version (see [Previewing and restoring a version](#previewing-and-restoring-a-version)). In a shared draft, a collaborator's **Edit from here** has the same effect on your undo history.

Known limitations: after an undo or redo the caret doesn't always return to where the change was ([#233](https://github.com/sssubscript/write/issues/233)), and the browser's own **Undo** (**Edit › Undo** in the menu bar, or **Undo** in the right-click menu) bypasses this history and can undo something different ([#234](https://github.com/sssubscript/write/issues/234)).

### Bold, italic, and underline

**Cmd/Ctrl+B**, **Cmd/Ctrl+I**, and **Cmd/Ctrl+U** toggle bold, italic, and underline on the selected text (see the shortcut table above). Strikeout and all caps only come in through an FDX import or a paste from Write.

- **Where they work.** Only on the screenplay text in Write mode. In Annotate mode, in the title field, and while you preview a version from **History**, they don't change the script. Formatting applied by a script calling `document.execCommand("bold")` (or `"italic"`, `"underline"`) doesn't reach the script either.
- **Typed text takes the styles of the character before it.** Typing at the end of a bold word continues in bold, and text you type or paste from another app over a selection takes the styles of the character just before the selection. For example, typing a replacement over a bold word in the middle of a plain sentence gives plain text.
- **At the start of a paragraph there is no character before the caret**, so text typed there is plain, even when the paragraph's first word is styled. This includes typing over a selection that starts there: selecting a bold word at the start of a paragraph and typing a replacement loses the bold. Select the new text and press the shortcut again to restyle it.
- **Enter, Backspace, and Delete.** **Enter** at the end of a styled paragraph starts the next element unstyled. **Backspace** at the start of a non-empty paragraph still does nothing, so it can't join a styled paragraph to the one above. Joining two paragraphs with **Delete** at the end of the first keeps the styles of the text that moves. Deleting a styled range removes its styles.
- **Element types that are already styled.** Lyrics are always shown in italics, and New act and End of act are always underlined, by their element type. Toggling italic on Lyrics, or underline on an act break, still stores the style (it is kept in versions, copied with the text, and written to Export Final Draft), but the page shows no change.
- **Shared drafts.** Styling syncs to collaborators like typing. When you style a range while a collaborator types in the same paragraph, the two merge: text they type inside the range you are bolding ends up bold.
- **Versions and signing.** Styles sync, and saved versions, shared drafts, copy and paste within Write, and Export Final Draft keep them. A style change is not yet a signed edit, though: it isn't recorded under `operations` and doesn't count toward a version's "signed changes" ([#493](https://github.com/sssubscript/write/issues/493)). A **History** preview shows the version's text in its styles and highlights text whose styling differs from the current text, and **Edit from here** restores the version's styles. In a [signed archive](#signed-archive), styles appear in the unsigned `paragraphs` snapshot, and in the paragraphs stored with each signed version under `checkpoints`.

### Dual dialogue

Dual dialogue is two speeches printed side by side, for characters talking at the same time. A speech is a Character and the Parentheticals and Dialogue under it. The first speech is on the left, and the speech after it on the right.

**Dual dialogue** in the Write toolbar makes and breaks a pair for the speech the caret is in:

- **Making a pair.** With the caret anywhere in a speech (its Character, a Parenthetical, or a Dialogue) that comes right after another speech, the button puts it beside that speech.
- **Breaking a pair.** Inside a pair the button shows as pressed. Clicking it with the caret in either speech breaks the pair, and the right speech goes back below the left one.
- **When it is disabled.** In the first speech of a run of speeches (there is nothing before it to stand beside), outside speeches, and while you preview a version from **History**.
- Making or breaking a pair is a signed edit, recorded like typing, and one step for **Undo** and **Redo**.

Editing inside a pair:

- **Enter** at the end of the left speech inserts an Action between the two speeches, as it does after any Dialogue. The speeches are no longer next to each other, so the pair breaks and the right speech drops below. Changing the new paragraph to a Parenthetical or Dialogue (it then belongs to the left speech), or deleting it, pairs them again.
- Changing the right speech's Character to another type breaks the pair; changing it back to Character restores it.
- The caret and the arrow keys follow the script's order: through the left speech, then the right speech, then on to the paragraph after the pair.

**Copy and paste.** Copying a pair puts both speeches on the clipboard, one after the other. Pasting them back gives two ordinary speeches, not a pair; use the button to pair them again.

**History.** A preview shows each version's pairs as they were when it was saved, and **Edit from here** restores them. A change that only makes or breaks a pair isn't highlighted as a difference in the preview, because the text and element types are the same.

**Pages.** A pair is laid out as one unit, as tall as its taller speech. It moves to the next page as a whole rather than splitting, and a pair taller than a page starts a new page that grows to fit it (see [Pages](#pages)).

For how pairs are imported from and exported to Final Draft, see [Importing and exporting](#importing-and-exporting).

### Pages

The script is laid out on printed-size pages, and page breaks are placed automatically as you write. A Character never ends up at the bottom of one page with its lines on the next: the Character and the Dialogue and Parentheticals under it move to the next page together. Each page shows its number in the top-right corner. When the paragraph you're typing in grows past the foot of a page and moves to the next one, the caret moves with it and typing continues normally.

Nothing is cut off when an element is taller than a page:

- **A single element taller than a page** isn't split. It starts a new page, and that page grows to fit it. A Character followed by a single Dialogue taller than a page is treated the same way: the two move to a new page together, which grows to fit them.
- **A dialogue block taller than a page** that has more than one Dialogue or Parenthetical under its Character is split between those elements, never inside one. The first page ends with "(MORE)", and the next page starts with the character's name followed by "(CONT'D)".
- **A dual dialogue pair** is never split. It takes as much of the page as its taller speech, moves to the next page as a whole when it doesn't fit, and a pair taller than a page gets a page of its own that grows to fit it (see [Dual dialogue](#dual-dialogue)).

**Single page** in the toolbar shows the whole script on one continuous page with no page breaks; **Paged view** switches back. The choice isn't remembered: after a reload the script opens in paged view again.

**Select All** (Cmd/Ctrl+A) selects the whole script, across every page.

## Notes and annotations

Use **Annotate** mode to mark up a script without changing its text. Every note is signed with your device key, so collaborators can see who left it.

To add a note:

1. Switch from **Write** to **Annotate** in the toolbar.
2. Choose a tool: **Highlight**, **Strike**, **Replace** (suggests replacement text), or **Comment**. Comment is selected by default.
3. Select the text you want to mark. With the mouse, drag across it or double-click a word; the dialog opens with the quoted text when the mouse button is released. On a phone or tablet, long-press a word and drag the selection handles; from the keyboard, extend a selection with Shift and the arrow keys (or Shift+Home/End). For touch and keyboard selections the dialog opens once the selection stops changing for a moment with nothing pressed, so release Shift or lift your finger when the selection is right. Closing the dialog without saving doesn't reopen it for the same selection; select different text to start another note.
4. Type your note, and for **Replace** the replacement text, then choose **Sign and add**. Press Enter to save or Escape to cancel. Shift+Enter adds a line break in the note.

A selection that spans several paragraphs becomes one note per paragraph.

The element-type select is disabled in Annotate mode, so you can't change a paragraph's type there.

Notes are listed in the **Notes** tab of the side panel. Only a note's author sees **Remove** on it, so you can remove your own notes but not anyone else's.

Notes can overlap: you can mark text that already has a note, and each note gets its own card in the **Notes** tab. Each card shows the time of day the note was added, not the date.

Each tool marks the text on the page the same way in **Write** and **Annotate** modes:

- **Highlight**: a yellow background.
- **Strike**: a red line through the text.
- **Replace**: a red tint with a red line through the text. The replacement text appears only on the note's card, after an arrow (`→ text`), not on the page.
- **Comment**: a dotted teal underline.

Where notes overlap, their markings combine, so text with both a Highlight and a Comment has a yellow background and a dotted underline.

In **Write** mode, **Hide notes** hides the note markup on the page so you can read the script clean, and **Show notes** brings it back.

Note cards don't link to their place in the script: clicking a card does nothing. The quote on a card shows the text in the case you typed it, even for elements that appear in uppercase on the page, such as Scene heading, Character, and Transition.

#### When the text under a note is edited

Notes stay attached to their text as the script is edited: they move when text is inserted or deleted around them, and a note is dropped when all of the text it marks is deleted. The quote on a note's card follows the text it now covers, so typing inside a highlighted word changes the quote shown on the card.

How splitting and joining paragraphs affects notes:

- **Enter in the middle of a noted phrase** inserts a line break inside the same element (see [Writing](#writing)), so the note stays on the phrase and its quote now includes the line break. The card shows that line break as a space, as it does for any note that spans a line break.
- **Joining paragraphs** with **Delete** at the end of a paragraph, or **Backspace** at the start of the next one, keeps the notes on both paragraphs. Notes on the second paragraph move with its text into the joined paragraph.
- **Typing over, cutting, or pasting over a selection that spans paragraphs** keeps the notes on the text that survives. A note on the last paragraph of the selection moves with its remaining text into the joined paragraph, shrinking to the part that wasn't replaced, as a delete inside one paragraph does. A note whose text is all inside the selection is dropped.
- **Undo** of a join is one step: it restores both paragraphs and puts the second paragraph's notes back on it.

How cutting and pasting affect notes (see [Copy, cut, and paste](#copy-cut-and-paste)):

- **Pasting inside a note**, anywhere between its first and last characters, makes the pasted text part of the note, as typing does, and the card's quote includes it.
- **Pasting over the start of a note** shrinks the note to its text after the paste. **Pasting over a whole note**, or cutting it, removes the note.
- **Pasting several Write elements inside a note** keeps only the first pasted element in the note's paragraph. The rest of the note's text moves with the text after the caret into the last pasted element's paragraph. The note ends at the caret, so that moved text is no longer noted. Until [#418](https://github.com/sssubscript/write/issues/418) is fixed, the note instead stretches over the pasted text.
- **Undo** of a Cut or a paste also restores the notes it changed or removed, on their original text.

Moving a note doesn't change who wrote it: when you edit text around a collaborator's note, the note keeps its author and signature, and its new position is signed separately by you. The card still shows the collaborator's name, and only they see **Remove** on it. Your own notes are signed again with your key when your edit moves them.

In a shared draft, notes follow the same rule as text in [Undo and redo](#undo-and-redo): Undo reverses only your own changes, so a collaborator's Undo never adds or removes your notes.

## Title, details, and scenes

### Title

Click the title in the top bar to rename the script. Press Enter or click away to save, or press Escape to cancel. A title you are still typing is also saved if you reload, close, or switch away from the tab. In a shared draft, a collaborator's rename doesn't replace a title you are in the middle of typing. A blank title becomes "Untitled screenplay". The title names exported files: **Export Final Draft** and **Export signed archive** use it as the file name, with spaces and punctuation turned into hyphens.

Renaming is not a signed edit and does not count as an unsaved change, so it doesn't appear in a signed version's history.

### Screenplay details

Open **Screenplay details** with the document icon next to the title, or by clicking a genre chip or the logline in the top bar. In the dialog you can:

- Choose up to **two genres** from Comedy, Drama, Horror, Sci-Fi, Action, Adventure, Thriller, Fantasy, and Western. Once two are selected, the others are disabled until you deselect one.
- Write a logline of up to **1000 characters**. Leading and trailing spaces are trimmed, and saving a blank logline removes it.

Choose **Save details** to apply your changes. Saving writes only the fields you changed, so in a shared draft it keeps a collaborator's newer logline or genres. While the dialog is open, a field you haven't edited shows a collaborator's change as soon as it arrives. Like the title, details are not signed and don't count as an unsaved change.

The selected genres appear as chips next to the title, followed by the logline. On narrower windows the top bar drops them to make room:

- At window widths of **1400px and below**, the logline is hidden, so on a typical 1280–1366px laptop you only see it in the Details dialog.
- At phone widths (**760px and below**), the genre chips are hidden as well (see [Phones and narrow windows](#phones-and-narrow-windows)).

**In a shared draft** (see [Sharing and collaboration](#sharing-and-collaboration)), saved details reach every writer in the room right away: the genre chips and logline in each collaborator's top bar update as soon as one writer clicks **Save details**.

- The dialog shows the details as they were when you opened it. It doesn't update while it's open, so a collaborator's change that arrives in the meantime isn't shown until you close and reopen it.
- **Save details** always writes both the logline and the genres from your dialog, even a field you didn't touch and even when you changed nothing. Whoever saves last wins for both fields, so saving from a dialog that was opened before a collaborator's save silently replaces their logline and genres with the older values. This is a known issue ([#381](https://github.com/sssubscript/write/issues/381)). Until it's fixed, close and reopen the dialog before you edit if a collaborator may have changed the details.

**Details aren't part of saved versions.** A signed version holds only the script text and its notes, so the title, genres, and logline aren't stored in it:

- While you preview an older version from **History**, the top bar still shows the **current** title, genres, and logline, not the ones the script had when that version was saved.
- The title and **Edit screenplay details** stay enabled during a preview. Renaming or saving details there changes the live script, not the version you're previewing.
- **Edit from here** restores the version's text and notes but leaves the current title and details as they are (see [Previewing and restoring a version](#previewing-and-restoring-a-version)).

**Import FDX** opens a new script with no logline or genres, because Write doesn't import FDX metadata other than the title page (see [Importing and exporting](#importing-and-exporting)). In a shared draft, importing doesn't change the shared script's details, and it doesn't affect a collaborator's open Screenplay details dialog.

### Scenes

The **Scenes** tab in the left panel lists every scene heading in the script. The list follows the script as you type: changing any element to **Scene heading** with the element-type select adds it to the list right away, labeled with the heading's full text. Long headings wrap onto more lines instead of being cut off. A scene heading that is empty or only spaces shows as "Untitled scene", and you can still pick and drag it like any other scene.

In a script without scene numbers, the numbers in the list (01, 02, …) are positions in the list, and they are recomputed after every move. They are not stored in the script, and they are not exported to FDX.

A script imported from Final Draft with scene numbers shows each scene's own number instead, as written (such as `12` or `12A`), in the list and in both page margins beside the heading. Those numbers stay with their scenes when you move or add scenes, and **Export Final Draft** writes them back. A scene added in Write has no number, so it shows none and never renumbers the imported scenes.

Click a scene to scroll the script so its heading is centered. Picking a scene only scrolls: it doesn't move the caret or focus, so click in the script to start typing there (see [#363](https://github.com/sssubscript/write/issues/363)). Picking works in Paged view, Single page, and Annotate mode, and while you preview a version from **History**, where the list shows the previewed version's scenes.

To reorder scenes, **drag a scene** in the list with the mouse. There is no keyboard way to move a scene yet (see [#363](https://github.com/sssubscript/write/issues/363)).

- The scene heading moves together with every paragraph after it, up to the next scene heading. Paragraphs before the first scene heading stay where they are.
- Drop on the top half of a scene to place the dragged scene before it, or on the bottom half to place it after.
- Press Escape to cancel a drag.

A move is a signed edit, and **Cmd/Ctrl+Z** undoes it: undo restores the previous scene order, and notes on the moved paragraphs stay attached to them. Dragging is disabled while you preview a version from **History**.

Importing an FDX file or starting a new script switches the left panel to the **Scripts** tab (see [Scripts](#scripts)).

## Versions and history

Write keeps a signed history of saved versions for each script. Open the **History** tab in the side panel to see them, newest first, with the version you're working from at the top.

### Saving a version

A version holds the script text and its notes at the moment it was saved. Versions are saved in three ways:

- **Automatically**, 10 seconds after you stop editing. An automatic save is skipped when nothing has changed since the current version. In a shared draft, the pause counts from the last edit by anyone in the room, and one writer saves the automatic version for everyone: the others wait 3 seconds longer, and once that version reaches them their script shows as saved.
- With **Save signed version** at the bottom of the side panel, or **Save version** in the **•••** menu. Both open a dialog where you can type an optional "What changed?" message, then press Enter or click **Save version**. A manual save always creates a version, even when nothing has changed.
- With **Ctrl+S** (**Cmd+S** on macOS), which saves a version right away without the dialog.

While you're previewing an older version, Ctrl/Cmd+S does nothing, and the save buttons save your current text, not the version on screen. The preview stays open: the new version holds your current text and appears in History while the toolbar still says you're viewing the older one.

**The "What changed?" message.** A version's message is shown on its card, above the line that says how it was saved ("Saved manually" or "Saved automatically") and how many signed changes it holds. There is no length limit, and a long message wraps in full on the card, so a very long message makes a very tall card. Saves you don't type a message for are labelled for you:

- **Ctrl/Cmd+S** saves "Saved with keyboard shortcut", which shows on the card as its message.
- Clicking a card while you have unsaved edits saves them first as "Saved before viewing history", which also shows on the card (see [Previewing and restoring a version](#previewing-and-restoring-a-version)).
- Automatic saves, and dialog saves with an empty message, show no message line, only "Saved automatically" or "Saved manually".

**The Save signed version dialog.** Click **Save version** to save. Pressing Enter in the message field does nothing yet ([#351](https://github.com/sssubscript/write/issues/351)), and Ctrl/Cmd+S is ignored while any dialog is open, including this one. Press Escape or click **Cancel** to close the dialog without saving: the message you typed is kept and is still in the field the next time the dialog opens.

### The working card

When you have edits that aren't in a saved version yet, a **Current Working Version** card sits at the top of the History list. It shows the number the next version will get, "Unsaved Changes · Saves Automatically After You Pause", and the version your edits are based on. The card goes away once those edits are saved. The saved version you're working from is labelled **Current Saved Version**.

### Version numbers

Versions on the main line are numbered `v0`, `v1`, `v2`, and so on.

If you go back to an older version and edit from it, the new versions start a branch numbered `vN.M` after the version you started from. For example, editing from `v0` while `v1` exists saves `v0.0`, then `v0.1`, and so on. Editing from a branch version adds another `v0.M` version to the same branch rather than a deeper level, and always takes the next free number on that branch: **Edit from here** on `v0.0` while `v0.1` exists saves `v0.2`. Editing from the newest main-line version continues the main line instead of branching, so editing from `v2` while `v0.0` and `v1.0` exist saves `v3`.

Each card says where the version came from: **Initial Version**, **After vN** for a main-line version, or **Branched from vN** for a branch version, including one saved from another branch version (for example, **Branched from v0.0**). The version you're working from shows **Current Saved Version** instead, so a new branch version you just saved has no "Branched from" label until you save past it. Branch versions are indented in the list.

In a shared draft, every writer's saves share one numbering, and the next number is the next free one in the History everyone sees. Two writers can save at the same moment, or one can save while offline, before either sees the other's version. Both versions are kept and every number stays unique: the version that synced first keeps its number, and the other is numbered as if it had been saved from the same starting point after the first one, usually as a branch (for example, `v1.0` branched from `v1` when both writers saved from `v1`).

### Previewing and restoring a version

Click a version's card to preview it. If you have unsaved edits, they are saved as a version first, so nothing is lost. The script then shows that version read-only, in its own bold, italic, and underline, with each paragraph's differences from the current text highlighted. Text whose styling differs from the current text is highlighted too, so a style-only change is visible before you restore.

While previewing, the toolbar shows which version you're viewing and two buttons:

- **Return to current version** closes the preview and takes you back to your current text, unchanged.
- **Edit from here** replaces the script and its notes with that version's text and notes, and makes it the version you're working from. Undo history is cleared, so you can't undo back to the text you had before. That text is still in History, because it was saved as a version when you started the preview. Your next save starts a branch, as described in [Version numbers](#version-numbers).

Versions don't store the script's title or its genres and logline, so neither a preview nor **Edit from here** brings back older ones. The top bar keeps showing the current title and details during a preview, and you can still rename the script or save details there, which changes the live script (see [Screenplay details](#screenplay-details)).

In a shared draft (see [Sharing and collaboration](#sharing-and-collaboration)), **Edit from here** affects everyone in the room, not only the writer who clicked it:

- The script and its notes are replaced for every collaborator, and the restored version becomes everyone's **Current Saved Version**.
- Collaborators see a notice naming the version that was restored, which stays until they dismiss it.
- The text collaborators had is still in History, in the version the restorer's preview saved first ("Saved before viewing history"). Edits a collaborator made after that save and before the restore are not in that version.
- A collaborator's own undo history is cleared, as yours is, so it can't bring the replaced text back.
- A collaborator who is typing at that moment keeps their caret where it was, and the rest of what they type lands there. Characters the restorer had already received when they restored are part of the text being replaced, so they're replaced too.

### Signatures

Every version is signed with your device key, like every edit and note. The audit stamp above the Notes and History lists, "N/N signatures verified", checks the signatures on all of the script's edits, notes, and versions together. Its check mark turns red when any signature fails to verify. When none fail but some can't be checked, because the account provider's key for them isn't available or they name a provider this copy of Write isn't set up with, it shows an amber question mark and how many couldn't be checked. Write tries those again every few minutes and when the browser comes back online. Each signature covers the author's name and device id as well as the content, and must carry the author's identity assertion, so an entry whose author was relabelled or whose identity was removed fails verification.

Cards marked **Legacy Version · Not Previewable** are versions saved by an older release of Write without their content. They stay in the signed history, but you can't preview or restore them.

### Scripts

The **Scripts** tab in the left panel lists every script stored on this device. The open script shows its working version number, and other scripts show **DRAFT**. Click a script to switch to it.

The list is ordered by most recent use, not by when a script was created. Opening a script moves it to the top, and so does renaming it or adding or removing a paragraph, so switching to an older script pushes newer ones down. Typing inside existing paragraphs doesn't change the order.

The list has no delete or rename action. A script can't be removed from this device, and every **New script**, import, and opened invite link adds an entry that stays. To rename a script, open it and edit its title above the page (see [Title](#title)).

Each entry shows only the script's title, with no date or other detail, so scripts with the same title look identical in the list. A new script left untitled and an invite link whose script hasn't arrived yet both show "Untitled screenplay". Give scripts distinct titles to tell them apart.

**New script**, in the Scripts tab or the toolbar, asks for a title and opens a blank script. Press Enter or click **Create blank script** to create it, or press Escape to cancel. A title typed before cancelling is still in the field the next time the dialog opens. A blank or whitespace-only title creates a script named "Untitled screenplay". Each script keeps its own notes and its own versions, so starting or importing a new script never changes the history of another.

#### Opening a script in two tabs

Tabs of the same browser don't sync with each other live. With one script open in two tabs, edits and title changes made in one tab don't appear in the other until you reload it, and a script created in one tab doesn't appear in the other tab's **Scripts** list until a reload. Both tabs save to this device, and their edits merge when either tab reloads, but the merge can drop text. Until then the other tab shows a stale copy, so keep each script open in one tab at a time.

After a reload, the two tabs' changes combine like this:

- **Edits to different paragraphs, scene moves, notes, and versions are all kept.** Versions saved in both tabs keep unique numbers, and **Edit from here** in one tab keeps the other tab's typing on top of the restored text.
- **Text typed into a paragraph the other tab removed is dropped.** If one tab deletes a paragraph, or joins it into the paragraph next to it (for example with Backspace), text the other tab typed into that paragraph is gone from the script. It can come back only from a version saved in the typing tab before the reload.
- **The last title rename wins.** If both tabs rename the script, the title saved last replaces the other.

## Importing and exporting

Write reads and writes Final Draft `.fdx` files, but only the screenplay text, paragraph types, and inline text styles make the trip. Check these limits before you rely on FDX to move a script in or out.

**Import FDX opens the file as a new script.** The new script takes its title from the file's title page, or from the file name when the title page has no title (see the table below). The script you had open isn't changed: it stays in the **Scripts** list with its notes and saved signed versions, and you can switch back to it at any time.

An import always opens the new script, even in the middle of something else:

- **During a History preview** (see [Previewing and restoring a version](#previewing-and-restoring-a-version)), the preview closes and the imported script opens. It starts with an empty Undo history.
- **In a shared draft**, importing takes you out of the room. The imported script opens on this device only, and the top bar shows "Local only". Your collaborators stay in the shared script, and nothing from the imported file reaches them. To work on the imported script together, share it (see [Sharing a script](#sharing-a-script)).

What an import keeps and what it drops:

| Final Draft feature | On import |
| --- | --- |
| Paragraph types: Scene Heading, Action, Character, Parenthetical, Dialogue, Transition, Shot, General, New Act, End of Act, Lyrics | Kept, and exported under the same names. |
| Other paragraph types, such as Cast List, Outline 1, or a template's Teaser | Edited as Action, but the element-type select shows the original name and **Export Final Draft** writes the paragraph under it again. Choosing any type in the select, Action included, replaces the original name. |
| Paragraph text | Kept. Empty Action paragraphs are dropped. |
| Styled text runs: `Style` values Bold, Italic, Underline, Strikeout, and AllCaps, alone or combined (such as `Bold+Underline`) | Kept, and shown in the editor. Other `Style` values are dropped, and the text is kept. |
| Run fonts and colors: the `Font`, `Size`, `Color`, and `Background` attributes of a `<Text>` run | Dropped. The text is kept, in the script's own font. |
| Dual dialogue | Kept. The two speeches are shown side by side, whether the file wraps `<DualDialogue>` in an untyped `<Paragraph>` or not, and **Export Final Draft** writes each pair as one `<DualDialogue>` block inside a `<Paragraph>`. See [Dual dialogue](#dual-dialogue). |
| Title page | The title fills the script's title: the first centered lines, up to a blank line or a credit such as "by" or "Written by", joined with spaces. The rest of the title page text (authors, contact, draft date) is kept with the script and written back on export. Write doesn't show it, and its styling is dropped. |
| Scene numbers | Kept as written, including letter suffixes such as `12A`, and exported again. |
| Revisions (revision marks, colors, and sets) | Kept. A revised paragraph shows its revision mark in the right margin, and export writes the revision sets and marks back. Deleted revision text (`<DeletedText>`) is kept with its revision set and its place in the paragraph, and exported back there. It isn't shown in the editor or part of the editable text. If the text around it is edited, it moves with the text; it is dropped only from an Action paragraph whose remaining text is empty. |
| Script notes | Kept as Comment notes, signed by you, on the text right after each note (or right before it, for a note at the end of a paragraph). A note on an element with no text moves to the next element that has text. The note text stays out of the script. |
| Scene titles and summaries, locked pages, page breaks and alignment, headers and footers, SmartType lists | Dropped ([#461](https://github.com/sssubscript/write/issues/461), [#459](https://github.com/sssubscript/write/issues/459), [#460](https://github.com/sssubscript/write/issues/460)). |

How the text itself is read:

- **Encoding.** A byte-order mark decides the encoding first, then the `encoding` in the XML declaration (such as ISO-8859-1 or windows-1252), and otherwise the file is read as UTF-8. If the bytes don't match that encoding, or the encoding isn't one the browser supports, the import stops with an error and the open script is left unchanged, so no letters are silently replaced by `�`.
- **Whitespace.** Leading and trailing spaces inside a paragraph's `<Text>` are kept as they are in the file.
- **Adornments.** Text that Final Draft keeps in a separate run next to a character name, such as ` (V.O.)`, is joined onto the Character paragraph's text.
- **Blank lines.** Because empty Action paragraphs are dropped, blank Action lines in Write don't survive an export and re-import.
- **Styled text while you write.** Styles imported from FDX can be changed with **Cmd/Ctrl+B**, **Cmd/Ctrl+I**, and **Cmd/Ctrl+U**, and Export Final Draft writes them back. Text typed inside a paragraph takes the styles of the character before it, and text typed at the start of a paragraph is plain. See [Bold, italic, and underline](#bold-italic-and-underline).
- **Size.** There is no size limit. A full-length feature of about 2,800 paragraphs imports in under a second, and time grows in step with length. [docs/fdx-validation.md](./docs/fdx-validation.md) records the public scripts Write was tested with, how it compares with the Final Draft format, and the open issues for features it doesn't support yet.

**Export Final Draft writes a minimal FDX file.** The export is a Version 3 FDX file that holds the script's paragraphs, each with its type and text, and a title page. A paragraph imported with a type Write doesn't support keeps that type's name. Each styled range of the text is written as its own `<Text>` run with a matching `Style` attribute, such as `<Text Style="Bold+Underline">`, and the rest as plain `<Text>` runs; a paragraph with no styles is one plain run. The title page has the script's current title, centered, followed by any title page text kept from an import, so a renamed script exports with its new title. A script still called "Untitled screenplay" exports without a title, and with no title page at all when it kept none from an import, so importing the file names it after the file. Scene headings imported with a scene number keep it. It has no other metadata (logline, genres), no fonts, colors, or page layout, and no signed history. Formatting comes from whatever defaults the app that opens it uses. Notes are written as Final Draft script notes, each placed just before the text it marks; a Replace note's text ends with "Replace with:" and its replacement, and a Highlight or Strike with no note text is left out. Final Draft notes mark a point rather than a range, and they don't keep the note's kind, author, or signature. To save a copy that includes the signed notes and history, use **Export signed archive** instead, but note that Write can't import that file back (see [Signed archive](#signed-archive)).

**Exporting during a History preview.** **Export Final Draft** and **Export signed archive** save the script's current text, not the version on screen, and the file name doesn't name a version. This matches **Get Feedback** (see [Get Feedback](#get-feedback)). To export an older version, restore it with **Edit from here** first, then export.

**Invisible control characters.** Text pasted from Word or a PDF can carry invisible control characters that an FDX file can't hold. Write cleans them out when you paste, and **Export Final Draft** and **Get Feedback** drop any left in older drafts: Word's manual line break (vertical tab), a PDF page break (form feed), and Windows-style carriage returns become line breaks, and the others are removed. Exported files always open in Write's own **Import FDX**.

### Signed archive

**Export signed archive**, in the **•••** menu, saves the open script as a `<title>.subscript` file. It is a record of the script and its signed history for keeping or handing to someone else to check. It is export-only: Write has no way to import a `.subscript` file, so you can't use it to move a script to another device or browser. To move a script, share it (see [Sharing a script](#sharing-a-script)) or use **Export Final Draft**, which keeps only the text.

The file is JSON with these fields:

| Field | What it holds |
| --- | --- |
| `schema` | Always `org.subscript.signed-draft/v1`. |
| `exportedAt` | When the file was exported. |
| `owner` | The device ID of whoever created the script. |
| `title`, `logline`, `genres` | The script's title and details. |
| `paragraphs` | The script's current text: each paragraph's ID, type, text, and text styles. |
| `annotations` | Every note, as a signed entry. |
| `operations` | Every signed edit to the text and notes. |
| `checkpoints` | Every saved version, as a signed entry. Versions saved by current releases include the paragraphs and notes they were saved with. |

Each signed entry has a `payload`, an `author` block, a `signature` in unpadded base64url, and `algorithm` (always `Ed25519`). The `author` block holds the signer's device ID, name, public key (an Ed25519 JWK), and identity assertion: the provider's when they were signed in to an account, otherwise one signed by the device itself. The archive holds only public keys. Your device's private key never leaves the browser and is never written to the file.

Only part of the file is signed:

- `paragraphs`, `title`, `logline`, and `genres` are an unsigned convenience snapshot of the script as it was when you exported it. Edit them and nothing fails to verify.
- In each entry under `operations`, `annotations`, and `checkpoints`, the signature covers the `payload` together with the author's `id` and `name`. Entries signed by older releases cover the `payload` only. For those, the name is checked against the identity assertion instead.

Write doesn't provide a verifier for archives. The app checks the same signatures for the open script (see [Signatures](#signatures)), but not for an exported file. To check an entry yourself, import `author.publicKey` as an Ed25519 public key and verify the base64url-decoded `signature` against the UTF-8 bytes of `{"author": {"id": …, "name": …}, "payload": …}` (or, for older entries, of the payload alone) serialized as canonical JSON: object keys sorted, compared with JavaScript's `localeCompare`, and no whitespace. The canonical form is built by `canonical` in [`app/src/lib/identity_encoding.ts`](./app/src/lib/identity_encoding.ts), and the app's own check is `verify` in [`app/src/lib/identity_verify.ts`](./app/src/lib/identity_verify.ts), which also checks the identity assertion and the forms older releases signed (see [Identity assertions](#identity-assertions)).

## Get Feedback

**Get Feedback** sends the open script to Subscript so other writers can review it. It is the only feature that uploads your script to a server.

**When it appears.** The button shows in the top bar only when Subscript integration is on: `VITE_SUBSCRIPT_ENABLED=true` in a standalone build, or `subscriptEnabled: true` (`subscript-enabled="true"`) when embedded. A default local build doesn't show it. In a standalone build, `VITE_SUBSCRIPT_ENABLED=true` also makes the identity provider default to `/write/identity/config` on the current origin when `VITE_EDITOR_IDP_CONFIG_URL` isn't set. An embedded editor gets no such default, so pass `idpConfigUrl` yourself.

**What is sent.** Clicking it sends a multipart `POST /write/feedback` to the editor's current origin, with cookies (`credentials: "include"`) and an `X-CSRF-Token` header holding the `csrf_token` from the identity provider's config. The form has these fields:

| Field | Contents |
| --- | --- |
| `title` | The script's title |
| `logline` | The logline from Screenplay details |
| `categories[]` | One entry per genre |
| `file` | An FDX of the script's paragraphs, the same file and file name as **Export Final Draft** (see [Importing and exporting](#importing-and-exporting)) |

Notes, the signed history, saved versions, and your identity or device key are **not** sent.

**While you preview a version,** Get Feedback sends the current text, not the version on screen. This matches how saving works. To get feedback on an older version, restore it first.

**What happens next.** While the upload runs, the button reads "Uploading…" and is disabled. On success, the browser goes to the `redirect_url` the server returns, resolved against `homepage` (`VITE_HOMEPAGE`). If that URL points at the editor's own origin and the editor isn't served from the homepage's origin (for example `write.subscript.to` versus `subscript.to`), Write moves it onto the homepage's origin so the Subscript sign-in session applies. Only `http` and `https` addresses are followed. An upload that takes longer than 60 seconds is abandoned, and opening another script cancels it. If the upload fails, a message next to the button says why: the server's `error` text when it sends one, otherwise a general message for that kind of failure. Editing the script, its title, or its details clears the message.

**Sign-in.** The button shows whether or not you're signed in, and the server decides whether to accept the upload. When it answers 401, or any other 4xx status while you're signed out, the message includes a **Sign in** link to the provider's sign-in page, as long as the provider's config has a `sign_in_endpoint`. Without a `csrf_token` from the identity provider, for example when Write can't reach it, nothing is uploaded and the message asks you to reload the page.

**Running your own backend.** To support Get Feedback when self-hosting or embedding, serve `POST /write/feedback` on the same origin as the editor. Accept the multipart fields above and check the CSRF token against your session. Reply with JSON:

- Success: a 2xx status with `{"redirect_url": "..."}`. A relative URL is resolved against `homepage`.
- Failure: a non-2xx status with `{"error": "..."}`. Write shows the `error` text to the writer. Use 401 when they need to sign in. A 2xx reply without `redirect_url`, or a reply that isn't JSON, also counts as a failure.

## Sharing and collaboration

### Sharing a script

**Share draft** in the top bar puts the open script in a collaboration room. It adds a `#room=…` fragment to the page URL, holding a random room key, and opens a dialog with the full link and **Copy invite link**. Send that link to your collaborators.

Anyone with the link can join and edit. There are no roles, no read-only or comment-only links, and no way to remove one person: everyone in the room has the same full access, and the link can't be revoked.

### Opening an invite link

Opening an invite link opens the shared script as a new entry in your **Scripts** list. Your other scripts, including your local draft, are never merged into the room. The new script starts empty and fills in once a collaborator who has the script is in the room. Opening the same link again on this device reopens that script and rejoins its room, including when you paste it into a tab where that script is already open but local only.

The shared script is saved on your device like any other script, so it's still there, with its edits, after you leave the room.

### Who's in the room

The right side of the top bar shows the connection state:

- **Local only**: the script isn't in a room.
- **N in room**: the script is in a room, and N counts you plus every collaborator connected to it. It shows **1 in room** as soon as you share and a signaling relay is reached, before anyone has joined.
- **Connecting…**: the script is in a room and is still trying to reach a signaling relay.
- **Can't reach relay**: none of the configured signaling relays could be reached, for example because they are down, blocked by a firewall, or `VITE_SIGNALING_URL` is misconfigured. Nobody new can join until a relay is reachable; Write keeps retrying and switches to **N in room** once one answers. Collaborators already connected stay counted if the relay drops later.

Next to it, up to three collaborators appear as avatars: their initial on their presence color. Hover an avatar to see the collaborator's name. With four or more collaborators, only three avatars are shown and there is no "+N" marker, so the others can't be seen or hovered in the top bar; the count still includes them. Which three appear depends on the order in which your browser saw collaborators join, so two writers in the same room can see different avatars.

At window widths of 1400px and below, the count, the connection status (including **Can't reach relay**), and the avatars are hidden from the top bar; see [Phones and narrow windows](#phones-and-narrow-windows).

On the page, each collaborator's mouse pointer and text caret appear in their color, labelled with their name. Pointers follow these rules:

- A pointer is shared from every page and drawn only on the page the collaborator is pointing at, at the same spot on that page. It disappears when their mouse leaves the pages.
- Touch input never shares a pointer; only a mouse, trackpad, or pen does. Carets are shared either way.

How quickly someone drops out of the room depends on how they leave:

- **Closing the tab, reloading, or switching to another script** removes them from everyone's count and avatars within about a second.
- **A crashed browser or a lost network connection** leaves them counted, with their avatar and last pointer and caret still showing, for about 30 seconds before they drop off.

Each tab is its own participant. Opening the same invite link in a second tab, even on the same device, raises the count by one, and your own initial and name appear as a collaborator avatar in your other tab.

### Stopping sharing

There is no **Stop sharing** control. To leave the room, remove the `#room=…` fragment from the address bar and reload, or close the tab. Edits that were already synced stay in every participant's copy, and anyone who still has the link can rejoin the room whenever another participant is in it.

While the URL holds `#room=…`:

- **Switching scripts** or creating one leaves the room, and the newly opened script stays local. **Share draft** on the shared script later rejoins its original room.
- **Reloading the page** reopens the shared script in its room.

### What the signaling relay can see

Collaborators find each other through a signaling relay, by default the public y-webrtc relays listed under [Configuration](#configuration), which are run by third parties. The part of an invite link after `#room=` is the room key, and it never leaves your browser:

- The relay only sees a hash of the key, which it uses to match up browsers in the same room. It can't work the key back out from that.
- Every signaling message, including the connection offers browsers exchange to set up WebRTC, is encrypted with the key. The relay can't read them, join the room, or read the script.
- The relay does see which network addresses connect to the same room, and when.

The script itself syncs directly between browsers over encrypted WebRTC connections, and no server stores it. A TURN relay, when one is configured and needed, only forwards that encrypted traffic. Anyone who has the link can still join and read the script, so share it like a password. Links shared before this protection was added in [#143](https://github.com/sssubscript/write/pull/143) sent the key to the relays, so start a new share for sensitive scripts. [Run your own signaling worker](#self-hosting) if you don't want to depend on a third-party relay.

### Your name

The identity card, at the foot of the left panel, shows who you are signing as.

The **Local device username** is the name collaborators see on your avatar and pointer. It's also attached to every edit, note, and version you sign. Note cards show it on every collaborator's copy. History cards don't show who saved a version. Collaborators already in the room see a new name right away, and edits you sign from then on carry it. Edits and notes you signed earlier keep the name they were signed with.

When you aren't signed in to an account, click the name to edit it. Press Enter or click away from the field to save the new name, or press Escape to go back to the old one. Ctrl/Cmd+S in the field saves the name first, so the version is signed with it. A blank name isn't saved: the field goes back to the name in use.

The badge next to the name shows which kind of identity you have:

- **Local device** (a computer icon): you're signing with this browser's device key under the name you chose. Nobody has confirmed who you are.
- **Verified** (a check badge): you've signed in with an account through the site's identity provider. The card shows your account's full name, linked to your profile when the provider gives one, and your `@username` when it has one. You sign with your account's name, which can't be edited on the card, and your edits carry an assertion from the provider (see [Identity assertions](#identity-assertions)).

A **Sign In** button appears above the card only when the site has an identity provider configured (`VITE_EDITOR_IDP_CONFIG_URL`, or `idpConfigUrl` when embedded) and you aren't signed in. It goes to the provider's sign-in page, and signing in brings you back to the page you left, in the same shared room if you were in one. The room key isn't sent to the provider: it stays in this tab's session storage until you return. A default local build has no identity provider, so it never shows the button. It also stays hidden when the provider's config has no `sign_in_endpoint`, or when Write can't reach the provider or verify its token (see [When the provider fails](#when-the-provider-fails)).

## Phones and narrow windows

Write shrinks to fit narrower windows by hiding parts of the top bar and side panels. Each width below includes every change listed above it.

- At **1400px and below**, the logline, the connection status, and the presence avatars are hidden from the top bar, and pages are drawn at about 83% size.
- At **1180px and below**, the wordmark is hidden and the right (notes) panel narrows from 320px to 280px.
- At **760px and below** (phone widths):
  - The left panel becomes a drawer that slides in over the script. Open and close it with the panel button at the left of the top bar. It starts closed when you haven't set it before, and it closes when the window narrows to this width.
  - The right panel (Notes and History) becomes a drawer that slides in from the right, opened and closed with the right panel button in the top bar. It always starts closed, opening either drawer closes the other, and tapping outside it or pressing Escape closes it.
  - **Import FDX** moves into the **•••** Document menu, alongside export and **Save version**. The genre chips are hidden.
  - The element-type select moves to the right edge of the paragraph (the left edge for Transitions).
  - The toolbar doesn't fit and scrolls sideways; it shows no scrollbar. In Annotate mode the **Highlight**, **Strike**, **Replace**, and **Comment** buttons start off screen (in a 390px-wide window they sit at about x 385–717), so swipe the toolbar to the left to reach them.
  - In Annotate mode the element-type select is disabled, but it can stay visible on the paragraph you last edited, over its text, until you tap another paragraph ([#394](https://github.com/sssubscript/write/issues/394)).
- At **560px and below**, **New script** leaves the top bar. You can still start one from the **Scripts** tab in the left panel.
- At **420px and below**, **Share draft** moves from the top bar into the **•••** Document menu.

### Collapsing the side panels

Wider than 760px, each side panel has a collapse button: the left panel's sits in the top bar above the panel's right edge, and the right panel's sits at the panel's top-left corner. **Hide left panel** / **Hide right panel** collapses the panel to a narrow 42px strip, and the same button (**Show left panel** / **Show right panel**) brings it back. Whether each panel is collapsed is remembered across visits, in this browser's local storage under `subscript.editor.panel-preferences.v1`. At phone widths the panel buttons open and close the drawers instead. The right drawer's state is never saved, so it doesn't change the desktop setting.

### Known limitations

These phone-width problems are open:

- [#246](https://github.com/sssubscript/write/issues/246): on phones the element-type select covers the paragraph's text and can't be tapped, so you can't change an element's type by touch.
- [#247](https://github.com/sssubscript/write/issues/247): the scenes drawer stays open over the script after you pick a scene, tap outside it, or press Escape, and reopens after a reload.
- [#394](https://github.com/sssubscript/write/issues/394): in Annotate mode the disabled element-type select can cover the text of the paragraph you last edited.
- [#248](https://github.com/sssubscript/write/issues/248): narrowing a desktop window to phone width collapses the left panel, and it stays collapsed after you widen the window and reload.

## Developing

If you want to develop or run this locally, you can! This project uses TypeScript, React, Vite, and can be optionally deployed (for very cheap) to Cloudflare Workers.
Install dependencies and start the dev server with:

```sh
pnpm install
pnpm dev
```

This starts the app at `http://localhost:1430`. By default it connects to public y-webrtc signaling relays and the public STUN server included below, so peer-to-peer collaboration works out of the box; run your own [signaling worker](./signaling) if you want to self-host that piece too.

### Scripts

| Command | What it does |
| --- | --- |
| `pnpm dev` | Start the Vite dev server |
| `pnpm build` | Type-check and build a static production bundle to `app/dist` |
| `pnpm test` | Run the unit test suite (Vitest) |
| `pnpm test:e2e` | Run the browser end-to-end tests (Playwright, Chromium) against local dev servers: one default build, and one with `VITE_SUBSCRIPT_ENABLED=true` on the next port for the Get Feedback and identity provider specs. Run `pnpm --dir app exec playwright install chromium` once first |
| `pnpm lint` | Type-check and run Biome |
| `pnpm signal` | Run the signaling worker locally with `wrangler dev` |

## Configuration

Copy `app/.env.example` to `app/.env.local` and adjust as needed:

| Variable | Purpose | Default |
| --- | --- | --- |
| `VITE_HOMEPAGE` | Where the wordmark links | `https://subscript.to` |
| `VITE_SIGNALING_URL` | WebRTC signaling endpoints, comma-separated | `wss://y-webrtc-signaling.fly.dev,wss://y-webrtc.fly.dev` |
| `VITE_STUN_URL` | STUN server for NAT traversal | `stun:stun.l.google.com:19302` |
| `VITE_TURN_URL` / `VITE_TURN_USERNAME` / `VITE_TURN_CREDENTIAL` | Optional TURN relay for peers behind restrictive NATs | unset |
| `VITE_EDITOR_IDP_CONFIG_URL` | Identity provider config endpoint (see [Identity assertions](#identity-assertions)) | unset, or `/write/identity/config` when `VITE_SUBSCRIPT_ENABLED=true` |
| `VITE_CACHE_FLUSH_URL` | Same-origin URL that answers with `Clear-Site-Data: "cache"` (see [Stalled local storage](#stalled-local-storage)) | `/cache-flush`, which the Cloudflare worker serves |
| `VITE_SUBSCRIPT_ENABLED` | Set to `true` to turn on Subscript integration: shows the **Get Feedback** button (see [Get Feedback](#get-feedback)) and defaults the identity provider to `/write/identity/config` | unset (off) |

## Embedding Write in another page

Besides the standalone site, Write can be built as a drop-in component for a page you serve yourself — e.g. a Subscript page with its own `<head>` (analytics, meta tags, etc.) that just wants the editor somewhere in the body. Build it with:

```sh
pnpm --dir app build:embed
```

This produces a single dependency-free ES module at `app/dist-embed/subscript-write.js` (React and friends bundled in, styles injected at runtime, nothing else required on the page). Two ways to use it:

**As a custom element** — importing the module registers `<subscript-write>`:

```html
<script type="module" src="/assets/subscript-write.js"></script>
<subscript-write
  style="display:block; height:100vh"
  homepage="https://subscript.to"
  signaling-url="wss://your-signaling-worker"
  idp-config-url="/write/identity/config"
></subscript-write>
```

Attributes map to the config options below (kebab-case): `homepage`, `signaling-url`, `stun-url`, `turn-url`, `turn-username`, `turn-credential`, `idp-config-url`, `cache-flush-url`, and `subscript-enabled` (`"true"` or `"false"`). The `analytics` option has no attribute form; give the custom element a bridge through `window.subscriptWriteAnalytics` instead (see [Analytics bridge](#analytics-bridge)).

The element reads its attributes once, when it connects: it mounts on connect and unmounts on disconnect. Changing an attribute afterwards, for example `el.setAttribute("homepage", …)`, has no effect. To apply new config, remove the element and add it again, which remounts the editor and reopens the script.

**Programmatically**, from your own script:

```js
import { mount } from "/assets/subscript-write.js";

const editor = mount(document.getElementById("editor-slot"), {
  homepage: "https://subscript.to",
  signalingUrl: "wss://your-signaling-worker",
  idpConfigUrl: "/write/identity/config",
});

// later, if the slot is torn down:
editor.unmount();
```

`mount(element, config?)` returns `{ unmount }`. All config is optional and falls back to the same defaults as the standalone build (public STUN, subscript.to homepage, no IDP). See [`app/src/lib/config.ts`](./app/src/lib/config.ts) for the full `WriteConfig` shape — it's the same options as the `VITE_*` env vars below, just provided at runtime instead of build time, since an embedded bundle has no build-time env vars of its own.

### Stalled local storage

The first time a browser opens Write, it creates the IndexedDB databases for the device identity and the draft. If the writer leaves the page while that is starting, Chrome can keep the page frozen in the back/forward cache with the database creation pending. The next page that opens Write, from a link or the address bar rather than Back, then waits behind it on "Opening local draft…" until the cached page expires, about ten minutes later.

When opening a database takes longer than two seconds, Write fetches `cacheFlushUrl` once (`cache-flush-url` on the custom element, `VITE_CACHE_FLUSH_URL` in a standalone build). The host answers it with a `Clear-Site-Data: "cache"` header, which also empties the origin's back/forward cache, so Chrome evicts the frozen page and the open finishes. Any response body or status works; only the header matters. The standalone build defaults to `/cache-flush`, which the Cloudflare worker serves. An embedded editor gets no default, so the host page passes its own endpoint, or the open waits for the cached page to expire.

### Host page requirements and behavior

The editor shares the host page's window, document, and URL, so a host page should know the following:

- **Secure context required.** Write needs a [secure context](https://developer.mozilla.org/docs/Web/Security/Secure_Contexts) because it creates its device identity with Web Crypto. Serve the host page over HTTPS, or from `localhost` during development. On a plain-`http` origin with any other hostname, the editor shows "Write couldn't open your draft" with a message that it needs HTTPS or localhost.
- **Moving the element remounts it.** Re-parenting `<subscript-write>` in the DOM fires disconnect and then connect, so the editor unmounts and fully reopens: it loads the identity again, reopens the script, and reconnects to any share room. Don't move the element casually; place it once where it should stay.
- **Keyboard shortcuts.** Write listens for `keydown` on `window`, but handles a shortcut only when focus is inside the editor, or when nothing on the page has focus and the last click or focus was inside the editor. Shortcuts typed in the host page's own fields are left to the host. For the ones it handles, Write calls `preventDefault`: Ctrl/Cmd+S signs a version of the screenplay (except inside dialogs), and in Write mode Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z, and Ctrl/Cmd+Y undo and redo your own edits to the screenplay (except inside dialogs, `<input>`, and `<textarea>`; see [Undo and redo](#undo-and-redo)). Ctrl/Cmd+B, I, and U style text only while you type in the screenplay in Write mode. In Annotate mode, plain H, S, R, and C pick a markup tool unless focus is in a text field.
- **Styles.** The stylesheet injected into the host `<head>` (as `<style id="subscript-write-styles">`) applies only inside the editor's root element, `.subscript-write`, so host elements that share a class name such as `.topbar` or `.paragraph` aren't restyled. It relies on CSS [`@scope`](https://developer.mozilla.org/docs/Web/CSS/@scope), so the editor needs a browser that supports it.
- **Shared URL fragment.** The editor reads and rewrites the host page's `location.hash`. A `#room=…` parameter opens and joins that share room, a `hashchange` that adds one switches the editor to it, and sharing or leaving a shared script sets or removes `room` with `history.replaceState` (other fragment parameters are kept). Hosts that route on the fragment should leave the `room` parameter alone and expect these rewrites.
- **One editor per page.** Mount a single editor per page. Several editors on one page all open the same last-open local script as separate in-memory documents: edits in one don't appear in the others until reload, and one Ctrl/Cmd+S signs a version in each.


### Analytics bridge

Write sends no analytics on its own: it loads no analytics SDK, holds no keys, and makes no analytics requests. A host page that embeds Write can inject a bridge, either as the `analytics` option to `mount()` or, for the custom element, as `window.subscriptWriteAnalytics`, and forward what it receives to its own analytics:

```js
window.subscriptWriteAnalytics = {
  capture: (event, properties) => posthog.capture(event, properties),
  setPersonPropertiesOnce: (properties) => posthog.setPersonProperties({}, properties),
};
```

Without a bridge every call is a silent no-op, and a bridge that throws never breaks the editor. Events never carry document content, titles, or file names; properties outside each event's allowlist are dropped.

#### Events

Write calls `capture(event, properties)` for these events:

| Event | Properties | Fires when |
| --- | --- | --- |
| `document opened` | `shared` | A script opens in the editor: on every page load and reload, after **New script › Create blank script**, after **Import FDX**, and when switching scripts in the Scripts list. |
| `document created` | none | **New script › Create blank script** and **Import FDX**, just before that script's `document opened`. |
| `document exported` | `format`: `fdx` or `subscript` | Once per **Export Final Draft** (`fdx`) and once per **Export signed archive** (`subscript`). |
| `feedback shared` | `format`: `fdx` | After a successful **Get Feedback** upload, just before the page navigates to Subscript. |

- **`shared`** is `true` when the script opened through an invite link, or on a reload while the URL still holds `#room=…`. It is `false` for a script opened at `/`, even one that was shared before. **Share draft** on the open script emits no event, so `shared` stays `false` until the script is next opened.
- **`document created`** does not fire for the local draft Write creates by itself on a first visit, since the writer did not create it.
- **`feedback shared`** is followed immediately by a full-page navigation. A bridge that batches or sends asynchronously can lose it: flush the event, or send it with `navigator.sendBeacon` (for PostHog, `posthog.capture(event, properties, { transport: "sendBeacon" })`).

#### First-touch attribution

On a visitor's first visit, Write stores first-touch attribution in `localStorage`. Later visits never overwrite it, even with different UTM parameters. The stored values are:

- `utm_source`, `utm_medium`, `utm_campaign`: from the landing URL's query, trimmed and cut to 200 characters; omitted when absent or empty.
- `referring_domain`: the host name of `document.referrer`, or `$direct` when there is none.
- `landing_page`: the landing URL's origin and path only. The query string and fragment are dropped, so room keys in `#room=…` never reach the bridge.

Write passes the stored values to `setPersonPropertiesOnce` each time the editor mounts (or, for a bridge set later, on its first event), not only on the first visit, so the bridge should map it to a set-once call that ignores values already stored.

- **A bridge set after mount still receives it.** `capture` is looked up on every event, and a `window.subscriptWriteAnalytics` set or replaced after mount receives the stored first-touch through `setPersonPropertiesOnce` on its first event, just before that event is captured.
- **Development builds call it twice.** The standalone app's development build (`pnpm dev`) runs under React StrictMode, which mounts the editor twice, so `setPersonPropertiesOnce` is called twice per load. Production builds call it once.

## Self-hosting

Everything Write depends on can be run by you:

- **The app** is a static site. Build it with `pnpm build` and serve `app/dist` from any HTTPS origin (Write needs a [secure context](https://developer.mozilla.org/docs/Web/Security/Secure_Contexts); plain `http` only works on `localhost`), or deploy it to Cloudflare Workers with `pnpm --dir app run deploy` (see [`app/wrangler.jsonc`](./app/wrangler.jsonc)).
- **Signaling** is a small Cloudflare Worker (see [`signaling/`](./signaling)) that only helps two browsers find each other over WebRTC — it never sees your document. Every room goes through one Durable Object instance that keeps the room registry in memory; redeploying the worker clears the registry, and peers re-subscribe on their own. It is an open relay: it doesn't check `Origin`, authenticate clients, or limit topics or message size, so consider putting it behind Cloudflare rate limiting (see [It is an open relay](./signaling/README.md#it-is-an-open-relay)). Share links carry a room key in the URL fragment that never leaves the browser: relays only see a hash of it as the signaling topic, and the key encrypts every signaling message, so a relay can't join a room or read a draft (see [What the signaling relay can see](#what-the-signaling-relay-can-see)). Deploy your own with `pnpm --dir signaling run deploy` and point `VITE_SIGNALING_URL` at it.
- **STUN** defaults to Google's free public STUN server, which is enough for most direct peer connections and requires no setup.
- **TURN** is optional and only needed for peers behind especially restrictive NATs/firewalls that can't connect directly. Point `VITE_TURN_URL` (plus username/credential) at any standard TURN server (e.g. [coturn](https://github.com/coturn/coturn)) if you need it.

None of these components store your screenplay. Document content only ever lives in participants' browsers and travels directly between them.

## Deploying

The canonical [write.subscript.to](https://write.subscript.to) deployment is built and published by [`.github/workflows/deploy.yml`](./.github/workflows/deploy.yml) on every push to `main`, via GitHub Pages with a custom domain (see [`app/public/CNAME`](./app/public/CNAME)).

To deploy your own fork to Cloudflare instead:

```sh
cd app
pnpm install
pnpm run deploy:dry-run   # sanity check
pnpm run deploy
```

Wrangler uses [`wrangler.jsonc`](./app/wrangler.jsonc) and serves the built Vite output from `dist/` with SPA fallback enabled.

## Identity assertions

By default, Write creates a self-issued Ed25519 assertion bound to a device-local key. It's cryptographically verifiable but marked `self-issued` — it identifies a device, not an account.

To wire Write up to your own account system, run an identity provider with three endpoints (a config, a token endpoint, and a key set) and point `VITE_EDITOR_IDP_CONFIG_URL` (`idpConfigUrl` when embedded) at the config. Write then signs with the writer's account name and attaches the provider's token, which ties the account to the device key.

Endpoint URLs may be absolute, or paths on the origin Write runs on. They must use HTTPS unless they are on that same origin. The dev server (`pnpm dev`) also allows `http://localhost`, `http://127.0.0.1`, and `http://[::1]`.

### Config endpoint

Write sends a `GET` with cookies when it loads and each time it needs a new token. Answer with a 2xx status, even for a signed-out visitor, and this JSON:

```json
{
  "issuer": "https://accounts.example.com",
  "audience": "subscript-editor",
  "token_endpoint": "https://accounts.example.com/write/token",
  "jwks_uri": "https://accounts.example.com/write/jwks.json",
  "sign_in_endpoint": "https://accounts.example.com/sign_in",
  "authenticated": true,
  "csrf_token": "…"
}
```

| Field | Required | Meaning |
| --- | --- | --- |
| `issuer` | Yes | The provider's URL, with or without a trailing slash. |
| `audience` | Yes | The value the token's `aud` claim must contain. The signature audit also accepts `subscript-editor`, so entries signed with it still verify after you switch to another value. |
| `token_endpoint` | Yes | Where Write requests a token. |
| `jwks_uri` | Yes | Where Write loads the keys that verify tokens. |
| `sign_in_endpoint` | No | The sign-in page. Without it there is no **Sign In** button. Write adds a `return_to` query parameter (see [Returning from sign-in](#returning-from-sign-in)). |
| `authenticated` | No | Send `false` when the visitor is signed out. Only `false` means signed out: with any other value, or none, Write requests a token. |
| `csrf_token` | No | Sent back as the `X-CSRF-Token` header on the token request, which is empty without it. [Get Feedback](#get-feedback) sends it too, and doesn't work without it. |

### Returning from sign-in

`return_to` is the page to send the writer back to: its path and query when `sign_in_endpoint` is on Write's own origin, such as `/write?draft=1`, or its full URL when the endpoint is on another origin. Check it against the addresses you serve Write from before redirecting to it.

The URL fragment, which can hold a room key, is never included. Write restores it when the writer returns to that page in the same tab.

### Token endpoint

When the visitor is signed in, Write sends a `POST` with cookies, `Content-Type: application/json`, the `X-CSRF-Token` header, and this body:

```json
{
  "device_jwk": { "kty": "OKP", "crv": "Ed25519", "x": "…" },
  "nonce": "…"
}
```

`device_jwk` is the device's public key and may have other JWK members, such as `key_ops`. `nonce` is a new random string for each request. Check the session and the CSRF token, then answer with a 2xx status and `{"token": "…"}`. Any other answer counts as a failure.

The token is a JWT signed with RS256. Its header needs `"alg": "RS256"` and a `kid` that names a key in the key set. Its claims are:

| Claim | Required | Value |
| --- | --- | --- |
| `iss` | Yes | The config's `issuer`. A trailing slash on either one is ignored |
| `aud` | Yes | The config's `audience`, or an array that contains it |
| `sub` | Yes | A stable ID for the account, as a string |
| `name` | Yes | The account's full name, which the writer signs with |
| `iat` | Yes | When the token was issued, in seconds since the Unix epoch |
| `exp` | Yes | When the token expires, in seconds since the Unix epoch |
| `nonce` | Yes | The `nonce` from the request |
| `cnf` | Yes | `{"jwk": <the device_jwk from the request>}`. Write compares `kty`, `crv`, and `x`. |
| `nbf` | No | When the token becomes valid, in seconds since the Unix epoch |
| `preferred_username` | No | Shown as `@username` on the identity card |
| `picture` | No | Avatar image URL |
| `profile` | No | Profile page URL, linked from the name on the identity card. Without it, the name is plain text. |

Write allows 60 seconds of clock difference when it checks `iat`, `nbf`, and `exp`. It keeps using a token until 60 seconds before it expires. The next time it signs something after that, it loads the config again and requests a new token. Give tokens a lifetime well over a minute, such as an hour. Otherwise Write requests a new one for every signature.

The token is stored with every entry the writer signs. Collaborators and anyone given a [signed archive](#signed-archive) can read it, so don't put private data in it or accept it as a login credential elsewhere.

### Key set

`jwks_uri` returns the public RSA signing keys as `{"keys": [{"kty": "RSA", "kid": "…", "n": "…", "e": "AQAB"}]}`. Write requests it without cookies when it is on another origin. Every collaborator's browser needs it to verify account entries, so it must be readable without signing in.

Write keeps the keys it loaded while the page is open, and loads them again when a token or entry uses a key it doesn't have. When you rotate keys, publish the new key before you sign with it. Open pages then pick it up without a reload.

### Providers on another origin

If the provider isn't on the same origin as Write, its endpoints need CORS headers:

- **Config and token endpoints**: `Access-Control-Allow-Origin` with Write's exact origin (not `*`) and `Access-Control-Allow-Credentials: true`. The token endpoint must also answer the preflight `OPTIONS` request, allowing `POST` and the `Content-Type` and `X-CSRF-Token` headers.
- **Key set**: `Access-Control-Allow-Origin: *`, or each origin that opens the scripts.

The session cookie must also be one the browser sends on cross-origin requests. If the provider is on a different site, not just another subdomain, that means `SameSite=None; Secure`, and browsers that block third-party cookies still won't send it.

### When the provider fails

If the config, token, or key request fails, or the token doesn't pass the checks above, Write signs as the local device. The identity card shows the device name and the **Local device** badge, with no **Sign In** button, and a message below the card says the account could not be verified. The same happens when a token refresh fails while a script is open: entries signed from then on carry the device name. Reload the page to try the provider again.

A slow provider doesn't keep you from your script. If it hasn't answered within 2.5 seconds, the script opens with the local device identity, or with the identity already in use when you switch scripts, and the account is added when the provider answers. What you sign before then carries the device name. A token refresh works the same way: after one second, Write signs with the old token until it expires, then as the local device until the refresh finishes. A request that takes longer than 10 seconds counts as failed.

The signature audit (see [Signatures](#signatures)) also needs the provider. To verify an entry signed with an account, it checks that the token was valid when the entry was signed, and that one of the provider's keys signed it. The issuer, the key set address, and the expected audience always come from the config at `VITE_EDITOR_IDP_CONFIG_URL` (`idpConfigUrl` when embedded), never from the entry. An entry from any other issuer counts as "couldn't be checked", and so does every account entry when no provider is configured. Each browser remembers the config's issuer, key set address, and audience, and the keys that have verified a token, so entries signed with those keys still verify while the provider is unreachable. If the config or the key isn't remembered and can't be loaded within 10 seconds, the entry counts as "couldn't be checked", not as failed. Entries signed as the local device verify without the provider.

### Current identity provider limits

- **Changing the issuer.** Keep `issuer` the same. After a change, entries signed under the old issuer show as "couldn't be checked". You can move the key set to a new `jwks_uri` as long as it still has the old keys.
- **Old keys.** Keep every key you have signed tokens with in the key set. Once a key is no longer published, its entries verify only in browsers that have already used that key, and elsewhere they show as "couldn't be checked". Removing a leaked key from the key set doesn't make those browsers stop accepting entries signed with it, but new sign-ins always need a published key.

## Project layout

```
write/
├── app/          # The React + Vite screenplay editor (deployed as a static site / Cloudflare Worker)
└── signaling/    # Standalone Cloudflare Worker for y-webrtc peer discovery
```

## License

[MIT](./LICENSE) — do what you like with it. If you build something on top of Write, we'd love to hear about it: [subscript.to](https://subscript.to).

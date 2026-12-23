- Fixed the editor in WebKit: Enter that confirms a composed word no longer splits the
  paragraph or picks from the menu, and maths and links go in at the cursor.
- Fixed joining then deleting quickly, buttons in a row of text boxes losing the
  selection, words of a pasted table running together, and the first letter in an empty field
  being an undo step of its own.
- Typing no longer redraws the blocks beside it, and the check waits for a pause, so a
  document at the 20,000-block limit keeps up.
- Named every list, table and movable chip for screen readers, and announced problem
  counts and an empty insert menu.
- Added `effigy test:browser`, which drives the editor in WebKit, Firefox and Chromium.

# Clipboard captures

- `web.html` is Chromium's clipboard HTML after Select All and Copy on a test
  page with a heading, quote, nested list, rule, code and table.
- `word.html` excerpts the first three generated list paragraphs and two list
  levels from a [Word 2016 clipboard capture][word]. The excerpt omits the local
  paths and document metadata.
- `google-docs.html` excerpts the first two generated list items from a
  [Google Docs clipboard capture][docs]. The nested list is a sibling of its
  parent item in the capture.

[word]: https://github.com/ckeditor/ckeditor5/blob/af6bc576ebc9b912dfa5a442aaf8b61d71d5ccc4/packages/ckeditor5-paste-from-office/tests/_data/list/nested/input.word2016.html
[docs]: https://github.com/ckeditor/ckeditor5/blob/af6bc576ebc9b912dfa5a442aaf8b61d71d5ccc4/packages/ckeditor5-paste-from-office/tests/_data/paste-from-google-docs/lists/nested-ordered-lists/input.html

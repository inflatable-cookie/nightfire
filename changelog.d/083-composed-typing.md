- Fixed typing from Android on-screen keyboards, whose keys the editor kept from the
  text. Only the key that ends a composed word in WebKit is stopped now, and Enter and
  Backspace from those keyboards start and join list items.
- Fixed Backspace in a list item whose words were just deleted: it did nothing.

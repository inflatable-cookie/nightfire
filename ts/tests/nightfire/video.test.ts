import { describe, expect, it } from "bun:test";
import { readVideo } from "../../src/editor/video";

describe("reading a video address", () => {
  it.each([
    [
      "https://www.youtube.com/watch?v=abc_-1&t=1m30s",
      { provider: "youtube", video_id: "abc_-1", start: 90 }
    ],
    ["https://youtu.be/abc?t=42", { provider: "youtube", video_id: "abc", start: 42 }],
    ["https://www.youtube.com/shorts/abc", { provider: "youtube", video_id: "abc" }],
    [
      "https://www.youtube-nocookie.com/embed/abc",
      { provider: "youtube", video_id: "abc", no_cookie: true }
    ],
    [
      "https://vimeo.com/123/0a1b#t=10s",
      { provider: "vimeo", video_id: "123", start: 10, hash: "0a1b" }
    ],
    [
      "https://player.vimeo.com/video/123?h=0a1b",
      { provider: "vimeo", video_id: "123", hash: "0a1b" }
    ],
    ["https://audioboom.com/posts/123-a-talk", { provider: "audioboom", video_id: "123" }],
    [
      '<iframe width="560" src="https://www.youtube.com/embed/abc?start=5&amp;rel=0"></iframe>',
      { provider: "youtube", video_id: "abc", start: 5 }
    ]
  ])("%s", (address, video) => {
    expect(readVideo(address)).toEqual(video as ReturnType<typeof readVideo>);
  });

  it.each([
    "",
    "abc",
    "https://example.com/watch?v=abc",
    "https://youtube.com.example.com/watch?v=abc",
    "https://www.youtube.com/watch?v=a%22b",
    "https://vimeo.com/about",
    "javascript:alert(1)"
  ])("refuses %s", (address) => {
    expect(readVideo(address)).toBeNull();
  });
});

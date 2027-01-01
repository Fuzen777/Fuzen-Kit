import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { describeEffort } from "../src/core/index.js";
import { CommentFeed, type CommentFeedEntry } from "../src/react/index.js";

const ENTRIES: CommentFeedEntry[] = [
  {
    id: "first",
    author: "Fuzen",
    time: "16:12",
    body: "Mirror the two ways.",
    excerpt: "Mirror the two ways.",
    state: "done",
    answers: [{ id: "first-answer", author: "Claude", agent: true, effort: "high", time: "16:40", body: "Both are one animation now." }],
  },
  { id: "second", author: "Fuzen", time: "17:05", body: "The box is smaller.", state: "question", actions: <button>Reply</button> },
  { id: "third", author: "Fuzen", time: "17:20", body: "Add a long chip.", state: "seen" },
];

const texts = (container: HTMLElement) => [...container.querySelectorAll(".fui-feed-body, .fui-feed-folded-text")].map((node) => node.textContent);

describe("CommentFeed", () => {
  it("shows the newest first with the writing box above, or the other way around", () => {
    const { container, rerender } = render(<CommentFeed entries={ENTRIES} composer={<textarea />} />);
    expect(texts(container)).toEqual(["Add a long chip.", "The box is smaller.", "Mirror the two ways."]);
    const isBoxFirst = () =>
      Boolean(container.querySelector("textarea")!.compareDocumentPosition(container.querySelector(".fui-feed-list")!) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(isBoxFirst()).toBe(true);
    rerender(<CommentFeed entries={ENTRIES} order="oldest" composer={<textarea />} />);
    expect(texts(container)[0]).toBe("Mirror the two ways.");
    expect(isBoxFirst()).toBe(false);
  });

  it("folds a finished entry to one line, and keeps the keyboard on its button", () => {
    render(<CommentFeed entries={ENTRIES} />);
    expect(screen.queryByText("Both are one animation now.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Mirror the two ways/ }));
    expect(screen.getByText("Both are one animation now.")).toBeTruthy();
    const fold = screen.getByRole("button", { name: "Fold" });
    expect(document.activeElement).toBe(fold);
    fireEvent.click(fold);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: /Mirror the two ways/ }));
  });

  it("leaves finished entries open when asked, or without a line to fold to", () => {
    const { rerender } = render(<CommentFeed entries={ENTRIES} foldDone={false} />);
    expect(screen.getByText("Both are one animation now.")).toBeTruthy();
    rerender(<CommentFeed entries={[{ ...ENTRIES[0]!, excerpt: undefined }]} />);
    expect(screen.getByText("Both are one animation now.")).toBeTruthy();
  });

  it("names the state and the agent's effort", () => {
    render(<CommentFeed entries={ENTRIES} foldDone={false} />);
    expect(screen.getByText("Question for You")).toBeTruthy();
    expect(screen.getByRole("img", { name: "Reasoning Effort: High" }).querySelectorAll('[data-on="true"]')).toHaveLength(3);
  });

  it("unfolds only what arrives after it opened", () => {
    const { container, rerender } = render(<CommentFeed entries={ENTRIES} foldDone={false} />);
    expect(container.querySelectorAll('[data-new="true"]')).toHaveLength(0);
    const answer = { id: "late", author: "Claude", agent: true, time: "Now", body: "Added." };
    rerender(<CommentFeed entries={[...ENTRIES.slice(0, 2), { ...ENTRIES[2]!, answers: [answer] }]} foldDone={false} />);
    const arrived = container.querySelectorAll<HTMLElement>('[data-new="true"]');
    expect(arrived).toHaveLength(1);
    expect(within(arrived[0]!).getByText("Added.")).toBeTruthy();
  });

  it("scrolls to what a person adds, never to what an agent adds", () => {
    const { container, rerender } = render(<CommentFeed entries={ENTRIES} scrolls />);
    const list = container.querySelector(".fui-feed-list")!;
    list.scrollTop = 80;
    const fromAgent: CommentFeedEntry = { id: "agent", author: "Claude", agent: true, time: "Now", body: "Started." };
    rerender(<CommentFeed entries={[...ENTRIES, fromAgent]} scrolls />);
    expect(list.scrollTop).toBe(80);
    rerender(<CommentFeed entries={[...ENTRIES, fromAgent, { id: "mine", author: "Fuzen", time: "Now", body: "Thanks." }]} scrolls />);
    expect(list.scrollTop).toBe(0);
  });

  it("says so when there is nothing", () => {
    render(<CommentFeed entries={[]} emptyText="No notes yet." />);
    expect(screen.getByText("No notes yet.")).toBeTruthy();
  });
});

describe("describeEffort", () => {
  it("ranks known levels, keeps unknown ones without bars, and skips a missing one", () => {
    expect(describeEffort("XHigh")).toEqual({ label: "Extra High", bars: 4 });
    expect(describeEffort("turbo")).toEqual({ label: "turbo", bars: null });
    expect(describeEffort(" ")).toBeNull();
  });
});

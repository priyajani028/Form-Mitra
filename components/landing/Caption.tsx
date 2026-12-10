/** A small paper card about one thing in the scene; its pointer (CSS, by data-target) points toward that thing. */
export default function Caption({ text, target }: { text: string; target: string }) {
  return <p className="lp-caption" data-target={target}>{text}</p>;
}

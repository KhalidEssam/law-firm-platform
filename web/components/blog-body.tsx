// A small plain-text format keeps both article rendering and preview free of author HTML.
export function BlogBody({ text }: { text: string }) {
  const blocks = text.replaceAll('\r', '').split(/\n\s*\n/);
  return (
    <div className="story-body">
      {blocks.map((block, i) => {
        const lines = block.trim().split('\n');
        if (lines.length === 1 && block.trim().startsWith('## '))
          return <h2 key={i}>{block.trim().slice(3)}</h2>;
        if (lines.every((l) => l.startsWith('- ')))
          return (
            <ul key={i}>
              {lines.map((l, j) => (
                <li key={j}>{l.slice(2)}</li>
              ))}
            </ul>
          );
        return <p key={i}>{block}</p>;
      })}
    </div>
  );
}

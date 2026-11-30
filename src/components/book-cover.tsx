import type { Book } from "@/lib/catalog";
import { BookOpen } from "lucide-react";
import { useState } from "react";

const art = new Map([
  ["bn-98", "/covers/gitanjali.webp"],
  ["g-1342", "/covers/pride-and-prejudice.webp"],
  ["bn-258", "/covers/kabuliwala.webp"],
  ["g-84", "/covers/frankenstein.webp"],
  ["g-1260", "/covers/jane-eyre.webp"],
]);

export function BookCover({ book, priority = false }: { book: Book; priority?: boolean }) {
  const [broken, setBroken] = useState<string>();
  const image = art.get(book.id) ?? book.cover;
  const tone = (book.title.codePointAt(0) ?? 0) % 5;

  return (
    <div className="book-cover" data-tone={tone} aria-hidden="true">
      {image && broken !== image ? (
        // The catalog's sizes and formats vary, so use intrinsic containment here.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={image} alt="" loading={priority ? "eager" : "lazy"} decoding="async" onError={() => setBroken(image)} />
      ) : (
        <div className="cover-lettering" lang={book.language}>
          <BookOpen />
          <strong>{book.title}</strong>
          <span>{book.author}</span>
        </div>
      )}
    </div>
  );
}

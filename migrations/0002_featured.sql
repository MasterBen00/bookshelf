INSERT INTO books
  (id, title, author, language, source, source_url, rights, upstream, sort_order, cover, description, subjects)
VALUES
  ('bn-98', 'গীতাঞ্জলি (১৯১৩)', 'রবীন্দ্রনাথ ঠাকুর', 'bn', 'wikisource',
   'https://bn.wikisource.org/wiki/গীতাঞ্জলি_(১৯১৩)', 'https://creativecommons.org/licenses/by-sa/4.0/',
   'গীতাঞ্জলি_(১৯১৩)', 1, '/covers/gitanjali.webp',
   'রবীন্দ্রনাথ ঠাকুরের কাব্যসংকলনের ১৯১৩ সালের বাংলা সংস্করণ।', '["কবিতা","বাংলা সাহিত্য"]'),
  ('g-1342', 'Pride and Prejudice', 'Jane Austen', 'en', 'gutenberg',
   'https://www.gutenberg.org/ebooks/1342', 'https://www.gutenberg.org/policy/license.html',
   '/ebooks/1342.epub.noimages', 2, '/covers/pride-and-prejudice.webp',
   'Elizabeth Bennet and Mr. Darcy navigate family expectations, reputation, and the cost of trusting first impressions.',
   '["Romance","Social fiction"]'),
  ('bn-258', 'কাবুলিওয়ালা', 'রবীন্দ্রনাথ ঠাকুর', 'bn', 'wikisource',
   'https://bn.wikisource.org/wiki/গল্পগুচ্ছ_(প্রথম_খণ্ড)/কাবুলিওয়ালা', 'https://creativecommons.org/licenses/by-sa/4.0/',
   'গল্পগুচ্ছ_(প্রথম_খণ্ড)/কাবুলিওয়ালা', 3, '/covers/kabuliwala.webp',
   'কলকাতার ছোট্ট মিনি আর এক আফগান ফলবিক্রেতার বন্ধুত্ব নিয়ে রবীন্দ্রনাথ ঠাকুরের ছোটগল্প।', '["ছোটগল্প","বাংলা সাহিত্য"]'),
  ('g-84', 'Frankenstein', 'Mary Shelley', 'en', 'gutenberg',
   'https://www.gutenberg.org/ebooks/84', 'https://www.gutenberg.org/policy/license.html',
   '/ebooks/84.epub.noimages', 4, '/covers/frankenstein.webp',
   'Victor Frankenstein creates a living being and recoils from it, setting both creator and creature on paths that converge in the Arctic.',
   '["Gothic fiction","Science fiction"]'),
  ('g-1260', 'Jane Eyre', 'Charlotte Brontë', 'en', 'gutenberg',
   'https://www.gutenberg.org/ebooks/1260', 'https://www.gutenberg.org/policy/license.html',
   '/ebooks/1260.epub.noimages', 5, '/covers/jane-eyre.webp',
   'An orphan who becomes a governess at Thornfield Hall must weigh love against her independence when a secret comes to light.',
   '["Gothic fiction","Coming of age"]')
ON CONFLICT(id) DO NOTHING;

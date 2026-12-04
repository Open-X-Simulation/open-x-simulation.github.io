/* Gallery content: the clips shown on the cards that stand on the globe (assets/main.js builds them;
   the number of cards follows from the globe's geometry, and clips repeat if there are fewer).
   Put clips in assets/gallery/ and add a line:
     { src: 'assets/gallery/clip-15.mp4', poster: 'assets/gallery/clip-15.jpg' }
   - src: mp4 / webm, short and muted (these are 4:3 loops of up to 6 seconds, 640px wide)
   - poster: still shown while the clip loads */
window.OXS_GALLERY = [
  { src: 'assets/gallery/clip-01.mp4', poster: 'assets/gallery/clip-01.jpg' },
  { src: 'assets/gallery/clip-02.mp4', poster: 'assets/gallery/clip-02.jpg' },
  { src: 'assets/gallery/clip-03.mp4', poster: 'assets/gallery/clip-03.jpg' },
  { src: 'assets/gallery/clip-04.mp4', poster: 'assets/gallery/clip-04.jpg' },
  { src: 'assets/gallery/clip-05.mp4', poster: 'assets/gallery/clip-05.jpg' },
  { src: 'assets/gallery/clip-06.mp4', poster: 'assets/gallery/clip-06.jpg' },
  { src: 'assets/gallery/clip-07.mp4', poster: 'assets/gallery/clip-07.jpg' },
  { src: 'assets/gallery/clip-08.mp4', poster: 'assets/gallery/clip-08.jpg' },
  { src: 'assets/gallery/clip-09.mp4', poster: 'assets/gallery/clip-09.jpg' },
  { src: 'assets/gallery/clip-10.mp4', poster: 'assets/gallery/clip-10.jpg' },
  { src: 'assets/gallery/clip-11.mp4', poster: 'assets/gallery/clip-11.jpg' },
  { src: 'assets/gallery/clip-12.mp4', poster: 'assets/gallery/clip-12.jpg' },
  { src: 'assets/gallery/clip-13.mp4', poster: 'assets/gallery/clip-13.jpg' },
  { src: 'assets/gallery/clip-14.mp4', poster: 'assets/gallery/clip-14.jpg' }
];

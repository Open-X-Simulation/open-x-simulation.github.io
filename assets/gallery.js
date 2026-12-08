/* Gallery content: the clips shown on the cards that stand on the globe (assets/main.js builds them;
   the number of cards follows from the globe's geometry, and clips repeat if there are fewer).
   Put clips in assets/gallery/ and add a line:
     { src: 'assets/gallery/clip-23.mp4', poster: 'assets/gallery/clip-23.jpg' }
   - src: mp4 / webm, short and muted (these are 4:3 loops of up to 6 seconds, 640px wide)
   - poster: still shown while the clip loads */
window.OXS_GALLERY = [
  { src: 'assets/gallery/clip-15.mp4', poster: 'assets/gallery/clip-15.jpg' },
  { src: 'assets/gallery/clip-04.mp4', poster: 'assets/gallery/clip-04.jpg' },
  { src: 'assets/gallery/clip-10.mp4', poster: 'assets/gallery/clip-10.jpg' },
  { src: 'assets/gallery/clip-02.mp4', poster: 'assets/gallery/clip-02.jpg' },
  { src: 'assets/gallery/clip-18.mp4', poster: 'assets/gallery/clip-18.jpg' },
  { src: 'assets/gallery/clip-21.mp4', poster: 'assets/gallery/clip-21.jpg' },
  { src: 'assets/gallery/clip-16.mp4', poster: 'assets/gallery/clip-16.jpg' },
  { src: 'assets/gallery/clip-19.mp4', poster: 'assets/gallery/clip-19.jpg' },
  { src: 'assets/gallery/clip-11.mp4', poster: 'assets/gallery/clip-11.jpg' },
  { src: 'assets/gallery/clip-07.mp4', poster: 'assets/gallery/clip-07.jpg' },
  { src: 'assets/gallery/clip-08.mp4', poster: 'assets/gallery/clip-08.jpg' },
  { src: 'assets/gallery/clip-22.mp4', poster: 'assets/gallery/clip-22.jpg' },
  { src: 'assets/gallery/clip-17.mp4', poster: 'assets/gallery/clip-17.jpg' },
  { src: 'assets/gallery/clip-20.mp4', poster: 'assets/gallery/clip-20.jpg' }
];

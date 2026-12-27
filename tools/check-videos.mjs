// Checks that every video in the library still exists and may be played on other sites: node tools/check-videos.mjs
import { allVideos } from '../public/video-list.js';

const videos = allVideos();
const problems = (await Promise.all(videos.map(async ([id, topic, channel]) => {
  const response = await fetch(`https://www.youtube.com/oembed?format=json&url=https://www.youtube.com/watch?v=${id}`);
  if (!response.ok) return `${topic} (${id}): not available, ${response.status}`;
  const { author_name: author } = await response.json();
  return author.trim() === channel ? null : `${topic} (${id}): the channel is now called ${author}`;
}))).filter(Boolean);
console.log(problems.length ? problems.join('\n') : `All ${videos.length} videos are available.`);
process.exitCode = problems.length ? 1 : 0;

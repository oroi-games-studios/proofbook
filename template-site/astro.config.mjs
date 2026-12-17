import starlightImageZoom from 'starlight-image-zoom';
import starlightScrollToTop from 'starlight-scroll-to-top';
import starlightSidebarTopics from 'starlight-sidebar-topics';
import starlightTelescope from 'starlight-telescope';
import { defineSite } from '@oroi-games-studios/proofbook/site';

export default defineSite({
  topics: starlightSidebarTopics,
  plugins: [starlightImageZoom(), starlightTelescope(), starlightScrollToTop()],
  results: false, // true puts the newest results and their pictures into the built site
});

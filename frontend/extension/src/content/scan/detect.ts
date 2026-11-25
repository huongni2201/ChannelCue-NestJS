export function detect() {
  const url = location.href;
  const host = location.hostname;
  let platform = null;
  if (host.includes("facebook.com")) platform = "facebook";
  else if (host.includes("tiktok.com")) platform = "tiktok";
  else if (host.includes("zalo.me")) platform = "zalo";

  const groupMatch = url.match(/facebook\.com\/groups\/(\d+|[A-Za-z0-9._-]+)/);
  const postMatch = url.match(/\/posts\/(\d+)/) || url.match(/story_fbid=(\d+)/);
  let kind = "other";
  if (groupMatch && /\/groups\/[^/]+\/?(?:$|\?)/.test(url)) kind = "group";
  else if (groupMatch && /\/posts\/|\/permalink\//.test(url)) kind = "post";
  else if (postMatch) kind = "post";
  else if (/facebook\.com\/(?:$|home|\?)/.test(url)) kind = "home";
  else if (/facebook\.com\/[A-Za-z0-9._-]+\/?$/.test(url)) kind = "profile";
  else if (/\/groups\/joins/.test(url)) kind = "groups-list";
  else if (/\/groups\/feed|\/groups\/discover/.test(url)) kind = "groups-list";

  return {
    platform,
    kind,
    href: url,
    groupId: groupMatch ? groupMatch[1] : null,
    postId: postMatch ? postMatch[1] : null,
    title: document.title,
    articles: document.querySelectorAll('[role="article"]').length,
    hasFeed: !!document.querySelector('[role="feed"]'),
  };
}

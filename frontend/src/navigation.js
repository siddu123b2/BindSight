const primary=[['Home','/'],['Project','/project'],['About','/about']]
export function navMarkup(expanded=false){
  const links=expanded?[...primary,['Account','/account']]:primary
  return links.map(([label,href])=>`<a href="${href}" data-route data-label="${label}"><span class="nav-word">${label}</span></a>`).join('')
}

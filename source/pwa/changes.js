import changesPath from "url:../changelog.html"
import MANIFEST_PATH from "url:../manifest.webmanifest"

export const fetchChangesAsText = async () => {
    const response = await fetch(changesPath)
    const html = await response.text()
    // the url may resolve to a full page (header, logo, styles) so keep only the release sections
    const doc = new DOMParser().parseFromString(html, 'text/html')
    const sections = Array.from(doc.querySelectorAll('section')).filter(section => section.querySelector('h4'))
    if (sections.length) return sections.map(section => section.outerHTML).join('')
    const main = doc.querySelector('#changes, main')
    return main ? main.innerHTML : doc.body.innerHTML
}

export const injectChangeLog = async (contentDiv) => {
	const log = await fetchChangesAsText()
	contentDiv.innerHTML = log
}


// Load the manifest file that has information about this release
// and app
export const getManifestData = async (manifestPath=MANIFEST_PATH) => {
	try {
	  const response = await fetch(manifestPath)
	  const data = await response.json()
	  if (data) 
	  {
		return data
	  }

	} catch (err) {
		console.error("Manifest could not be loaded",err)
		return null
	}
}

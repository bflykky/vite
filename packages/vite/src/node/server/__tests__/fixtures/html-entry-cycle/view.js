import { name } from './entry-with-view.js'
import { label } from './label.js'

export const view = () => `${label} ${name}`

import.meta.hot?.accept()

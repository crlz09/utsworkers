# Projects and Candidates on tablets

At viewport widths up to 1366px, Projects replaces its long project sidebar with
one native selector: All candidates, All projects, or an individual project with
location and assignment count. It changes only the existing view state. The full
sidebar remains on desktop and does not scroll the page when hidden on tablets.

Worker tables become labeled cards with the same contact information,
compensation editors, status controls and existing administrative permissions.
Tablet sorting controls use the existing sort state and direction toggle. The
all-projects table also becomes cards. Print layouts keep their original tables.

Candidates uses wrapping cards with full name, email, phone, state, status and
registration date. Its tablet sorting selector retains all original sort fields
and directions. Search and sorting continue to use the URL, preserving each
other's parameters. When the available content width reaches 900px, cards use
two columns; narrower tablet layouts use one. Desktop retains column headings.

Verification: local synthetic API with 23 projects, four workers, three
assignments, and long names/email addresses. Checked 834x1194, 1194x834 and
768x1024. Project selector stays around 100px tall, only the selected project's
workers are shown, compensation editing can be canceled, sort order changes,
and Candidates search survives sorting. No page width overflow at the checked
sizes. At 1512px the desktop sidebar, tables and directory column headings
return. Existing search, compensation and hiring-mode tests also pass.
No production records need to be edited for this verification. Physical iPad
Safari and its native selection/keyboard handling remain a device check.

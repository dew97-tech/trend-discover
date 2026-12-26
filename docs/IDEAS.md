# Ideas

Features that would make Trend Discover better to use, ranked by how much they help against
how much work they are. Each one starts from something the app cannot do today.

Size: **S** is one screen or one job, **M** touches data, API and UI, **L** needs outside
accounts or several parts.

## Done on `claude/quality-of-life`

| Feature | Problem it solves |
|---|---|
| Your writing style | Drafts never sounded like the author |
| Version history | Every save was stored, but nothing could show or restore one |
| Warning when a program is not running | Posts silently never arrived |
| Undo removing a trend | The API could restore trends, the app could not |
| Search everything with ⌘K | It only found pages, and trend search missed partial and short words |
| `php artisan dev` | Starting the app took four terminals |
| Write from your own idea or a link | Every post had to come from a collected trend |
| Feeds and focus topics in Settings | They were in code |
| Content calendar | Ready posts had no day |
| Notifications | You had to open the app to find out |
| Bulk actions in the Library | One post at a time |
| Six colour themes | Only one, in light and dark |

## Next

| Feature | Why it might be worth it | Size |
|---|---|---|
| **Results.** Enter views and reactions after posting, and see which styles and topics work | The only way to know what to write more of. Needs a few weeks of posts first | M |
| **Repeat check.** Warn when a draft is close to something you already posted | Matters once the archive grows | M |
| **Carousel export.** Turn a post into a PDF with one point per page | A format LinkedIn supports that the app cannot make | M |
| **Other languages.** Write posts in Bangla, for example | The quality rules are tuned for English and need testing first | M |
| **Publish approved posts to LinkedIn** | Saves the copy and paste. Needs a LinkedIn developer app and a connected account | L |
| **Backup and export.** Download all posts, versions and settings | Everything lives in one local database | S |

## Not planned

- **Publishing without approval.** The quality score cannot check facts, and a wrong post goes
  out under your name.

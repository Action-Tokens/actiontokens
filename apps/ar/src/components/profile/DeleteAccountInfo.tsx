import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";

import { site } from "@actiontokens/ar-core/site";

/** Where `/delete-account` lands on the signed-out profile page. */
export const DELETE_INFO_ID = "delete-account";

const { name } = site;
const { supportEmail } = site.contact;
const appHost = new URL(site.urls.fanApp).host;
const mailto = `mailto:${supportEmail}?subject=${encodeURIComponent(`Delete my ${name} account`)}`;

/**
 * How to delete an account, and what is deleted and kept, for the signed-out
 * profile page: the app stores ask for it on a public page.
 */
export function DeleteAccountInfo() {
  return (
    <section
      id={DELETE_INFO_ID}
      aria-labelledby="delete-info-title"
      className="ar-bevel rounded-ar text-ar-dim scroll-mt-[124px] space-y-4 p-4 text-[12.5px] leading-relaxed"
    >
      <div>
        <h2 id="delete-info-title" className="font-hud text-ar-text text-[16px] font-bold">
          Delete your {name} account
        </h2>
        <p className="mt-1">You can delete your {name} account and its data at any time.</p>
      </div>

      <Block title="On this page">
        <ol className="list-decimal space-y-1 pl-4">
          <li>
            Tap <B>Connect wallet</B> above and sign in to the account you want to delete.
          </li>
          <li>
            On your profile, tap <B>Delete my account</B> at the bottom.
          </li>
          <li>
            Type <B>DELETE</B>, then tap <B>Delete for good</B>.
          </li>
        </ol>
        <p className="mt-1.5">
          You can also do it on {appHost}, under <B>Settings</B>.
        </p>
      </Block>

      <Block title="Can’t sign in, or is your account an organization?">
        <p>
          Email <Support /> from the address on your account and ask us to delete it.
        </p>
      </Block>

      <DeletedAndKept />
    </section>
  );
}

/** The same facts under the signed-in profile's delete button, folded until asked for. */
export function DeleteAccountDetails() {
  return (
    <details className="text-ar-dim group text-[12.5px] leading-relaxed">
      <summary className="text-ar-faint hover:text-ar-text flex cursor-pointer list-none items-center justify-center gap-1 py-1 text-[12px] [&::-webkit-details-marker]:hidden">
        What&rsquo;s deleted and what we keep
        <ChevronDown size={13} className="transition-transform group-open:rotate-180" />
      </summary>
      <div className="ar-bevel rounded-ar mt-2 space-y-4 p-4">
        <DeletedAndKept />
        <Block title="Is your account an organization?">
          <p>
            Email <Support /> and we&rsquo;ll help you delete it.
          </p>
        </Block>
      </div>
    </details>
  );
}

/**
 * Describes services/account/delete.ts in packages/api and the `onDelete`s in
 * the Prisma schema: change them together.
 */
function DeletedAndKept() {
  return (
    <>
      <Block title="Deleted right away">
        <ul className="list-disc space-y-1 pl-4">
          <li>Your name, photo, bio, email address and sign-in</li>
          <li>Your collected pins and posts, mural coins, redeemed codes and playlists</li>
          <li>Your follows, likes, comments, event replies and bounty entries</li>
          <li>The murals you added and your mural scans</li>
        </ul>
      </Block>

      <Block title="Empty your wallet first">
        <p>
          If you signed up with email, Google or Apple, we hold your wallet&rsquo;s key. Send any
          collectibles, tokens or XLM in it to another wallet before you delete, or email us for
          help. We won&rsquo;t delete an account while its wallet still holds them.
        </p>
      </Block>

      <Block title="What we keep, and for how long">
        <ul className="list-disc space-y-1 pl-4">
          <li>
            <B>Order records:</B> the item, amount and date, no longer linked to your profile. Kept
            with no end date.
          </li>
          <li>
            <B>Activity log:</B> what was done and when, with the IP address and browser used, no
            longer linked to your profile. Kept with no end date.
          </li>
          <li>
            <B>Play counts:</B> which songs were played and when, with an account number but no name
            or email. Kept with no end date.
          </li>
          <li>
            <B>Photo files you uploaded:</B> no longer linked to your profile. Kept until you email
            us to erase them.
          </li>
          <li>
            <B>Blockchain records:</B> anything already on the public Stellar network is permanent,
            and nobody can erase it.
          </li>
        </ul>
      </Block>
    </>
  );
}

function Block({ title, children }: { title: ReactNode; children: ReactNode }) {
  return (
    <div>
      <h3 className="font-hud text-ar-text mb-1.5 text-[12.5px] font-bold">{title}</h3>
      {children}
    </div>
  );
}

const B = ({ children }: { children: ReactNode }) => (
  <strong className="text-ar-text font-semibold">{children}</strong>
);

const Support = () => (
  <a href={mailto} className="text-ar-accent-hot underline">
    {supportEmail}
  </a>
);

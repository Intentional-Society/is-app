import { HelperText } from "@/components/helper-text";
import { TextLink } from "@/components/text-link";

// Offers and needs are IS Web wishes, so IV points there and keeps none itself.
export function WishesLinkWidget() {
  return (
    <HelperText>
      Members share offers and needs as wishes. <TextLink href="/wishes">Open Wishes →</TextLink>
    </HelperText>
  );
}

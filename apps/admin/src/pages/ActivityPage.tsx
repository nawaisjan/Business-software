import { History } from "lucide-react";
import { EmptyState } from "@business-suite/ui";
import { ActivityTable } from "../components/ActivityTable";
import { Page, QueryView } from "../components/Page";
import { useCall } from "../lib/api";
import { useListParams } from "../lib/use-page";

export function ActivityPage() {
  const { page, pagination } = useListParams();
  const activity = useCall("activityList", { page }, { keep: true });
  return (
    <Page title="Activity">
      <QueryView query={activity}>
        {(data) => (
          <ActivityTable
            linkShops
            rows={data.rows}
            pagination={pagination(data.total)}
            emptyState={
              <EmptyState icon={History} title="Nothing yet" description="Everything our team does here is kept in this list." />
            }
          />
        )}
      </QueryView>
    </Page>
  );
}

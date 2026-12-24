import type { Locale } from "@/i18n/config";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { useTranslations, useLocale } from "next-intl";
import { getSupabaseClient } from "@/lib/supabase";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { toast } from "sonner";
import { trackUserEvent } from "@/app/actions/track-event";
import { pushProjectCreated, pushSampleReopened } from "@/lib/gtm";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/auth-provider";
import { useProfileDefaults } from "@/lib/use-profile-defaults";
import { usePlanCapability } from "@/lib/use-plan-capability";
import { Plus } from "lucide-react";
import type { Client, Project, ProjectStatus } from "@/types";
import { ClientDialog } from "@/components/dialogs/client-dialog";
import { appPath } from "@/lib/app-paths";
import {
  CURRENCIES,
  getDemoAccountMessage,
  getPlanErrorMessage,
  getProjectLimitMessage,
  isPlanLimitExceeded,
} from "@/lib/utils";
import { isAtActiveProjectLimit } from "@/lib/plan-limit-ux";

function buildFormSchema(t: ReturnType<typeof useTranslations>) {
  return z.object({
    name: z.string().min(2, t("validationNameRequired")),
    description: z.string().optional(),
    client_id: z.string().optional(),
    status: z.enum(["active", "completed", "cancelled"]).default("active"),
    start_date: z.string().optional(),
    end_date: z.string().optional(),
    address: z.string().optional(),
    phase: z
      .enum([
        "diagnosis",
        "design",
        "executive",
        "budget",
        "construction",
        "delivery",
      ])
      .optional(),
    tax_rate: z
      .string()
      .optional()
      .refine((val) => {
        if (!val || val.trim() === "") return true;
        const num = parseFloat(val);
        return !isNaN(num) && num >= 0;
      }, t("validationTaxNonNegative")),
    currency: z.string().optional(),
    multitax: z.boolean().optional(),
  });
}

interface ProjectDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  project?: Project | null;
  /** When create hits PLAN_LIMIT_EXCEEDED, parent can open PlanLimitModal. */
  onPlanLimitExceeded?: () => void;
}

export function ProjectDialog({
  open,
  onOpenChange,
  onSuccess,
  project,
  onPlanLimitExceeded,
}: ProjectDialogProps) {
  const t = useTranslations("DialogProject");
  const locale = useLocale() as Locale;
  const router = useRouter();
  const formSchema = buildFormSchema(t);
  const { user, effectivePlan } = useAuth();
  const profileDefaults = useProfileDefaults();
  const supabase = getSupabaseClient();
  const [clients, setClients] = useState<Client[]>([]);
  const [isClientDialogOpen, setIsClientDialogOpen] = useState(false);
  const [pendingClientId, setPendingClientId] = useState<string | null>(null);
  const [showStatusConfirmation, setShowStatusConfirmation] = useState(false);
  const [pendingStatus, setPendingStatus] = useState<ProjectStatus | null>(
    null
  );
  const [pendingFormValues, setPendingFormValues] = useState<z.input<
    typeof formSchema
  > | null>(null);

  const multitaxEnabled = usePlanCapability("costs_management", {
    minModality: "plus",
  });
  const defaultCurrency = profileDefaults?.default_currency ?? "EUR";
  const defaultTaxRateStr =
    profileDefaults?.default_tax_rate != null
      ? profileDefaults.default_tax_rate.toString()
      : "";

  const form = useForm<z.input<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      name: "",
      description: "",
      client_id: "",
      status: "active",
      start_date: new Date().toISOString().split("T")[0],
      end_date: "",
      address: "",
      tax_rate: "",
      currency: "EUR",
      multitax: false,
    },
  });

  useEffect(() => {
    async function loadClients() {
      const { data } = await supabase
        .from("clients")
        .select("*")
        .order("full_name");
      setClients(data || []);
    }
    if (open) loadClients();
  }, [open, supabase]);

  // Sincronizar el valor del cliente cuando la lista se actualiza y hay un cliente pendiente
  useEffect(() => {
    if (pendingClientId && clients.length > 0) {
      const clientExists = clients.some((c) => c.id === pendingClientId);
      if (clientExists) {
        form.setValue("client_id", pendingClientId, {
          shouldValidate: true,
          shouldDirty: true,
        });
        setPendingClientId(null);
      }
    }
  }, [clients, pendingClientId, form]);

  // Sugerir la dirección del cliente cuando se selecciona un cliente y el campo está vacío
  const clientId = form.watch("client_id");
  useEffect(() => {
    if (clientId && clients.length > 0) {
      const currentAddress = form.getValues("address");
      // Solo sugerir si el campo de dirección está vacío
      if (!currentAddress || currentAddress.trim() === "") {
        const selectedClient = clients.find((c) => c.id === clientId);
        if (selectedClient && selectedClient.address) {
          form.setValue("address", selectedClient.address, {
            shouldDirty: false,
          });
        }
      }
    }
  }, [clientId, clients, form]);

  useEffect(() => {
    if (project && open) {
      const startDate = project.start_date
        ? project.start_date.includes("T")
          ? project.start_date.split("T")[0]
          : project.start_date
        : new Date().toISOString().split("T")[0];

      const endDate = project.end_date
        ? project.end_date.includes("T")
          ? project.end_date.split("T")[0]
          : project.end_date
        : "";

      form.reset({
        name: project.name || "",
        description: project.description || "",
        client_id: project.client_id || "",
        status: project.status || "active",
        start_date: startDate,
        end_date: endDate,
        address: project.address || "",
        phase: project.phase || undefined,
        tax_rate:
          project.tax_rate !== null && project.tax_rate !== undefined
            ? project.tax_rate.toString()
            : "",
        currency: project.currency ?? "EUR",
        multitax: project.multitax === true,
      });
    } else if (!project && open) {
      form.reset({
        name: "",
        description: "",
        client_id: "",
        status: "active",
        start_date: new Date().toISOString().split("T")[0],
        end_date: "",
        address: "",
        phase: undefined,
        tax_rate: defaultTaxRateStr,
        currency: defaultCurrency,
        multitax: false,
      });
    }
  }, [project, open, form, defaultCurrency, defaultTaxRateStr]);

  async function onSubmit(values: z.input<typeof formSchema>) {
    // Check if status is changing to completed or cancelled and needs confirmation
    const isChangingToCompleted =
      project &&
      project.status !== "completed" &&
      values.status === "completed";
    const isChangingToCancelled =
      project &&
      project.status !== "cancelled" &&
      values.status === "cancelled";

    if (
      (isChangingToCompleted || isChangingToCancelled) &&
      !pendingFormValues
    ) {
      // Show confirmation dialog
      setPendingStatus(values.status as ProjectStatus);
      setPendingFormValues(values);
      setShowStatusConfirmation(true);
      return;
    }

    const isReopeningToActive =
      !!project &&
      project.status !== "active" &&
      (values.status || "active") === "active";

    try {
      // Pre-save Base/plan limit check when reopening to active (#233).
      if (isReopeningToActive) {
        const { count, error: countError } = await supabase
          .from("projects")
          .select("id", { count: "exact", head: true })
          .eq("status", "active")
          .neq("id", project.id);
        if (countError) throw countError;
        if (
          isAtActiveProjectLimit(count ?? 0, effectivePlan?.config) &&
          onPlanLimitExceeded
        ) {
          onPlanLimitExceeded();
          return;
        }
        if (isAtActiveProjectLimit(count ?? 0, effectivePlan?.config)) {
          const projectLimit = getProjectLimitMessage(locale);
          toast.error(`${projectLimit.title}. ${projectLimit.description}`, {
            duration: 8000,
            action: {
              label: projectLimit.viewPlans,
              onClick: () => router.push(appPath("/settings/plan")),
            },
          });
          return;
        }
      }

      // Transform tax_rate from string to number
      const taxRateTransformed = values.tax_rate
        ? values.tax_rate.trim() === ""
          ? undefined
          : parseFloat(values.tax_rate)
        : undefined;

      // Handle tax_rate: if empty, use last value (if editing) or 0 (if new)
      let taxRateValue: number | null = null;
      if (
        taxRateTransformed !== undefined &&
        taxRateTransformed !== null &&
        !isNaN(taxRateTransformed)
      ) {
        taxRateValue = taxRateTransformed;
      } else {
        // If empty and editing, use last known value
        if (
          project &&
          project.tax_rate !== null &&
          project.tax_rate !== undefined
        ) {
          taxRateValue = project.tax_rate;
        } else {
          // If new or no previous value, use 0
          taxRateValue = 0;
        }
      }

      // Convert empty strings to null for optional fields to avoid overwriting existing data
      const previousClientId = project?.client_id ?? null;
      const nextClientId =
        values.client_id && values.client_id.trim()
          ? values.client_id.trim()
          : null;

      const updateData: Record<string, unknown> = {
        name: values.name,
        client_id: nextClientId,
        status: values.status || "active",
        end_date: values.end_date || null,
        tax_rate: taxRateValue,
        currency: values.currency ?? "EUR",
        multitax: multitaxEnabled ? values.multitax === true : false,
      };

      // Only include optional fields if they have values
      if (values.description && values.description.trim()) {
        updateData.description = values.description;
      } else {
        updateData.description = null;
      }

      if (values.address && values.address.trim()) {
        updateData.address = values.address;
      } else {
        updateData.address = null;
      }

      if (values.start_date && values.start_date.trim()) {
        updateData.start_date = values.start_date;
      } else {
        updateData.start_date = null;
      }

      if (values.phase) {
        updateData.phase = values.phase;
      } else {
        updateData.phase = null;
      }

      // Si el estado cambia a "completed", establecer la fecha efectiva de finalización
      if (values.status === "completed") {
        // Solo establecer completed_date si el proyecto no estaba completado antes
        // Si ya estaba completado, mantener la fecha existente
        if (!project || project.status !== "completed") {
          updateData.completed_date = new Date().toISOString().split("T")[0];
        }
        // Si ya estaba completado, no incluir completed_date en el update para mantener el valor existente
      } else {
        // Si el estado cambia de "completed" a otro, limpiar la fecha efectiva
        if (project && project.status === "completed") {
          updateData.completed_date = null;
        }
      }

      if (project) {
        const { error } = await supabase
          .from("projects")
          .update(updateData)
          .eq("id", project.id);

        if (error) throw error;

        if (isReopeningToActive && project.is_sample) {
          void trackUserEvent("sample_reopened", {
            project_id: project.id,
          });
          pushSampleReopened();
        }

        if (nextClientId && nextClientId !== previousClientId) {
          void trackUserEvent("project_client_assigned", {
            project_id: project.id,
            client_id: nextClientId,
          });
        }

        toast.success(t("toastUpdated"));
      } else {
        const { data: created, error } = await supabase
          .from("projects")
          .insert([
            {
              ...updateData,
              user_id: user?.id,
            },
          ])
          .select("id")
          .single();

        if (error) throw error;

        void trackUserEvent("project_created", {
          project_id: created.id,
        });

        const { count: projectCount } = await supabase
          .from("user_events")
          .select("*", { count: "exact", head: true })
          .eq("user_id", user?.id ?? "")
          .in("event", ["project_created", "sample_reopened"]);

        const isFirst = (projectCount ?? 0) === 0;
        pushProjectCreated({
          is_first: isFirst,
        });

        if (nextClientId) {
          void trackUserEvent("project_client_assigned", {
            project_id: created.id,
            client_id: nextClientId,
          });
        }

        toast.success(t("toastCreated"));
        form.reset();
      }

      // Reset pending state
      setPendingFormValues(null);
      setPendingStatus(null);

      onSuccess();
    } catch (error: unknown) {
      const demoMsg = getDemoAccountMessage(error, locale);
      if (demoMsg) {
        toast.error(`${demoMsg.title}. ${demoMsg.description}`, {
          duration: 5000,
        });
        return;
      }
      if (isPlanLimitExceeded(error)) {
        if (onPlanLimitExceeded) {
          onPlanLimitExceeded();
          return;
        }
        const projectLimit = getProjectLimitMessage(locale);
        toast.error(`${projectLimit.title}. ${projectLimit.description}`, {
          duration: 8000,
          action: {
            label: projectLimit.viewPlans,
            onClick: () => router.push(appPath("/settings/plan")),
          },
        });
        return;
      }
      const planError = getPlanErrorMessage(error, locale);
      if (planError) {
        toast.error(`${planError.title}. ${planError.description}`, {
          duration: 5000,
        });
        return;
      }
      const errorMessage =
        error instanceof Error
          ? error.message
          : project
            ? t("toastUpdateError")
            : t("toastCreateError");
      toast.error(errorMessage);
    }
  }

  function handleConfirmStatusChange() {
    setShowStatusConfirmation(false);
    if (pendingFormValues) {
      void onSubmit(pendingFormValues);
    }
  }

  function handleCancelStatusChange() {
    setShowStatusConfirmation(false);
    setPendingFormValues(null);
    setPendingStatus(null);
  }

  return (
    <>
      <AlertDialog
        open={showStatusConfirmation}
        onOpenChange={setShowStatusConfirmation}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pendingStatus === "completed"
                ? t("confirmCompleteTitle")
                : t("confirmCancelTitle")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pendingStatus === "completed" ? (
                <>{t("confirmCompleteDescription")}</>
              ) : (
                <>{t("confirmCancelDescription")}</>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={handleCancelStatusChange}>
              {t("cancel")}
            </AlertDialogCancel>
            <AlertDialogAction onClick={handleConfirmStatusChange}>
              {t("confirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-[600px]">
          <DialogHeader>
            <DialogTitle>
              {project ? t("titleEdit") : t("titleNew")}
            </DialogTitle>
            <DialogDescription>
              {project ? t("descriptionEdit") : t("descriptionNew")}
            </DialogDescription>
          </DialogHeader>
          <Form {...form}>
            <form
              onSubmit={(e) => {
                void form.handleSubmit(onSubmit)(e);
              }}
              className="space-y-4"
            >
              {/* Primera línea: Nombre */}
              <FormField
                control={form.control}
                name="name"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel required>{t("nameLabel")}</FormLabel>
                    <FormControl>
                      <Input placeholder={t("namePlaceholder")} {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {/* Segunda línea: Cliente (optional — activation step #4) */}
              <FormField
                control={form.control}
                name="client_id"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("clientLabel")}</FormLabel>
                    <div className="flex gap-2">
                      <Select
                        onValueChange={(value) =>
                          field.onChange(value || undefined)
                        }
                        value={field.value || undefined}
                      >
                        <FormControl>
                          <SelectTrigger className="flex-1">
                            <SelectValue placeholder={t("clientPlaceholder")} />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {clients.map((client) => (
                            <SelectItem key={client.id} value={client.id}>
                              {client.full_name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        onClick={() => setIsClientDialogOpen(true)}
                        title={t("addClientAria")}
                        aria-label={t("addClientAria")}
                      >
                        <Plus className="h-4 w-4" />
                      </Button>
                    </div>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {/* Tercera línea: Dirección */}
              <FormField
                control={form.control}
                name="address"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("addressLabel")}</FormLabel>
                    <FormControl>
                      <Input placeholder={t("addressPlaceholder")} {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {/* Cuarta línea: Descripción */}
              <FormField
                control={form.control}
                name="description"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("descriptionLabel")}</FormLabel>
                    <FormControl>
                      <Textarea
                        placeholder={t("descriptionPlaceholder")}
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {/* Quinta línea: Fase y Estado */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <FormField
                  control={form.control}
                  name="phase"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t("phaseLabel")}</FormLabel>
                      <Select
                        onValueChange={field.onChange}
                        value={field.value}
                      >
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder={t("phasePlaceholder")} />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="diagnosis">
                            {t("phaseDiagnosis")}
                          </SelectItem>
                          <SelectItem value="design">
                            {t("phaseDesign")}
                          </SelectItem>
                          <SelectItem value="executive">
                            {t("phaseExecutive")}
                          </SelectItem>
                          <SelectItem value="budget">
                            {t("phaseBudget")}
                          </SelectItem>
                          <SelectItem value="construction">
                            {t("phaseConstruction")}
                          </SelectItem>
                          <SelectItem value="delivery">
                            {t("phaseDelivery")}
                          </SelectItem>
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="status"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t("statusLabel")}</FormLabel>
                      <Select
                        onValueChange={field.onChange}
                        value={field.value}
                      >
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder={t("statusPlaceholder")} />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="active">
                            {t("statusActive")}
                          </SelectItem>
                          <SelectItem value="completed">
                            {t("statusCompleted")}
                          </SelectItem>
                          <SelectItem value="cancelled">
                            {t("statusCancelled")}
                          </SelectItem>
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              {/* Quinta línea: Fechas */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <FormField
                  control={form.control}
                  name="start_date"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t("startDateLabel")}</FormLabel>
                      <FormControl>
                        <Input
                          type="date"
                          {...field}
                          value={field.value || ""}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="end_date"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t("endDateLabel")}</FormLabel>
                      <FormControl>
                        <Input
                          type="date"
                          {...field}
                          value={field.value || ""}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              {/* Moneda e Impuesto — editable on all plans (#213) */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <FormField
                  control={form.control}
                  name="currency"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t("currencyLabel")}</FormLabel>
                      <Select
                        onValueChange={field.onChange}
                        value={field.value ?? "EUR"}
                      >
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue
                              placeholder={t("currencyPlaceholder")}
                            />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {Object.entries(CURRENCIES)
                            .sort(([a], [b]) => a.localeCompare(b))
                            .map(([code, label]) => (
                              <SelectItem key={code} value={code}>
                                {label}
                              </SelectItem>
                            ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="tax_rate"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t("taxLabel")}</FormLabel>
                      <FormControl>
                        <Input
                          type="number"
                          min="0"
                          step="0.01"
                          placeholder={t("taxPlaceholder")}
                          {...field}
                          value={field.value || ""}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="multitax"
                  render={({ field }) => (
                    <FormItem
                      className={`col-span-2 flex flex-row items-start space-y-0 space-x-3 rounded-md border p-4 ${
                        !multitaxEnabled ? "opacity-60" : ""
                      }`}
                    >
                      <FormControl>
                        <Checkbox
                          checked={
                            multitaxEnabled ? field.value === true : false
                          }
                          onCheckedChange={(checked) => {
                            if (!multitaxEnabled) return;
                            field.onChange(checked === true);
                          }}
                          disabled={!multitaxEnabled}
                        />
                      </FormControl>
                      <div className="space-y-1 leading-none">
                        <FormLabel className="cursor-pointer">
                          {t("multitaxLabel")}
                        </FormLabel>
                        <FormDescription>
                          {multitaxEnabled
                            ? t("multitaxDescription")
                            : t("multitaxUpgradeHint")}
                        </FormDescription>
                      </div>
                    </FormItem>
                  )}
                />
              </div>

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => onOpenChange(false)}
                >
                  {t("cancel")}
                </Button>
                <Button type="submit">
                  {project ? t("saveChanges") : t("createProject")}
                </Button>
              </DialogFooter>
            </form>
          </Form>
        </DialogContent>

        <ClientDialog
          open={isClientDialogOpen}
          onOpenChange={setIsClientDialogOpen}
          client={null}
          onSuccess={async (clientId) => {
            if (clientId) {
              // Recargar la lista de clientes y seleccionar el nuevo
              const { data } = await supabase
                .from("clients")
                .select("*")
                .order("full_name");
              if (data) {
                setClients(data);
                setPendingClientId(clientId);
              }
              setIsClientDialogOpen(false);
              // La creación ya se confirma con un toast en ClientDialog
            }
          }}
        />
      </Dialog>
    </>
  );
}

import type { Locale } from "@/i18n/config";
import { useForm, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { useTranslations, useLocale } from "next-intl";
import { getSupabaseClient } from "@/lib/supabase";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormDescription,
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
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "sonner";
import { pushBudgetCreated } from "@/lib/gtm";
import { useEffect, useMemo, useRef, useState } from "react";
import { Package, Plus, Search } from "lucide-react";
import { CatalogProductSelectCard } from "@/components/catalog-product-select-card";
import { ProductDetailModal } from "@/components/product-detail-modal";
import { ProductImageUpload } from "@/components/product-image-upload";
import type { Product, ProjectItem, Space } from "@/types";
import Link from "next/link";
import { getDemoAccountMessage, reportError } from "@/lib/utils";
import { appendCurrencyToLabel } from "@/lib/formatting";
import {
  buildCatalogProductInsertFromProject,
  buildCatalogProductUpdateFromProject,
} from "@/lib/catalog-product-from-project";
import { useAuth } from "@/components/auth-provider";
import { useSuppliers } from "@/hooks/use-suppliers";
import { useAppFormatting } from "@/components/providers/app-formatting-provider";
import { usePlanCapability } from "@/lib/use-plan-capability";
import { trackUserEvent } from "@/app/actions/track-event";
import { SupplierDialog } from "./supplier-dialog";
import { Checkbox } from "@/components/ui/checkbox";
import {
  buildAddItemFormSchema,
  shouldBlockNumericKey,
} from "@/lib/add-item-form-schema";
import {
  ADD_ITEM_REPEAT_KEEP_KEYS,
  buildRepeatDefaults,
  resolveNextCreateOrigin,
  resolveSubmitOrigin,
  type BudgetCreatedOrigin,
} from "@/lib/budget-entry-repeat";
import type { AddItemInitialValues } from "@/lib/budget-entry-duplicate";

export type { AddItemInitialValues };

const MAX_PRODUCT_IMAGE_SIZE_BYTES = 5 * 1024 * 1024; // 5MB

interface AddItemDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  onSuccess: () => void;
  /** Refresh list without closing (add-and-create-another). */
  onCreated?: () => void;
  item?: ProjectItem | null;
  spaceId?: string;
  supplierId?: string;
  /** Tracking origin when dialog opened (form | space_add | duplicate). */
  origin?: BudgetCreatedOrigin;
  /** Duplicate / external prefill for create mode. */
  initialValues?: AddItemInitialValues | null;
}

export function AddItemDialog({
  open,
  onOpenChange,
  projectId,
  onSuccess,
  onCreated,
  item,
  spaceId,
  supplierId,
  origin = "form",
  initialValues = null,
}: AddItemDialogProps) {
  const t = useTranslations("DialogAddItem");
  const locale = useLocale() as Locale;
  const { user } = useAuth();
  const { getCurrencySymbol } = useAppFormatting();
  const excludeFromBudgetOptionEnabled = usePlanCapability("pdf_export_mode", {
    minModality: "plus",
  });
  const costsManagementAtLeastPlus = usePlanCapability("costs_management", {
    minModality: "plus",
  });
  const supabase = getSupabaseClient();
  const [spaces, setSpaces] = useState<Space[]>([]);
  const [projectCurrency, setProjectCurrency] = useState<string | undefined>();
  const [projectTaxRate, setProjectTaxRate] = useState(0);
  const [projectMultitax, setProjectMultitax] = useState(false);
  const [products, setProducts] = useState<Product[]>([]);
  const { suppliers, refetch: refetchSuppliers } = useSuppliers({
    enabled: open,
  });
  const [, setSelectedProduct] = useState<Product | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [activeTab, setActiveTab] = useState("catalog");
  const [previewProduct, setPreviewProduct] = useState<Product | null>(null);
  const [isProductModalOpen, setIsProductModalOpen] = useState(false);
  const [isSupplierDialogOpen, setIsSupplierDialogOpen] = useState(false);
  const [pendingSupplierId, setPendingSupplierId] = useState<string | null>(
    null
  );
  /** File selected for new custom product; uploaded only after product is created */
  const [pendingImageFile, setPendingImageFile] = useState<File | null>(null);
  /** Size of image just uploaded (edit mode); included in product update so trigger can account for it */
  const uploadedImageSizeBytesRef = useRef<number | null>(null);
  /** Asset id from last upload; linked in products.asset_id */
  const uploadedAssetIdRef = useRef<string | null>(null);
  const addAnotherIntentRef = useRef(false);
  const [createOrigin, setCreateOrigin] = useState<BudgetCreatedOrigin>(origin);
  const isEditing = !!item;

  const productIdForUpload = item?.product_id ?? "";
  const formSchema = buildAddItemFormSchema(t);

  type FormValues = z.input<typeof formSchema>;

  const emptyFormDefaults = (taxRate = ""): FormValues => ({
    product_id: "",
    space_id: "none",
    supplier_id: "none",
    name: "",
    description: "",
    reference_code: "",
    reference_url: "",
    category: "",
    internal_reference: "",
    internal_notes: "",
    quantity: "1",
    unit_cost: "",
    markup: "20",
    unit_price: "",
    image_url: "",
    is_excluded: false,
    is_price_tbd: false,
    tax_rate: taxRate,
  });

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema) as unknown as Resolver<FormValues>,
    defaultValues: emptyFormDefaults(),
  });

  const lineTaxEditable = costsManagementAtLeastPlus && projectMultitax;

  // Filter products based on search query
  const filteredProducts = useMemo(() => {
    if (!searchQuery.trim()) return products;
    const query = searchQuery.toLowerCase();
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(query) ||
        p.description?.toLowerCase().includes(query) ||
        p.reference_code?.toLowerCase().includes(query)
    );
  }, [products, searchQuery]);

  // Auto-calculate price when cost or markup changes
  const unitCost = form.watch("unit_cost");
  const markup = form.watch("markup");
  const isPriceTbd = form.watch("is_price_tbd");

  useEffect(() => {
    if (isPriceTbd) return;
    if (unitCost && markup !== undefined) {
      const cost = parseFloat(String(unitCost)) || 0;
      const mark = parseFloat(String(markup)) || 0;
      const price = cost * (1 + mark / 100);
      form.setValue("unit_price", price.toFixed(2));
    }
  }, [unitCost, markup, form, isPriceTbd]);

  useEffect(() => {
    async function loadData() {
      const [{ data: rData }, { data: projectData }] = await Promise.all([
        supabase
          .from("spaces")
          .select("*")
          .eq("project_id", projectId)
          .order("created_at"),
        supabase
          .from("projects")
          .select("currency, tax_rate, multitax")
          .eq("id", projectId)
          .single(),
      ]);
      setSpaces(rData || []);
      setProjectCurrency(projectData?.currency);
      const loadedProjectTax = Number(projectData?.tax_rate ?? 0);
      const safeProjectTax = Number.isNaN(loadedProjectTax)
        ? 0
        : loadedProjectTax;
      setProjectTaxRate(safeProjectTax);
      setProjectMultitax(projectData?.multitax === true);
      const { data: pData } = await supabase
        .from("products")
        .select("*, supplier:suppliers(name)")
        .order("name");
      setProducts(pData || []);

      // Load item data if editing (after products are loaded)
      if (item && open) {
        // Si tiene producto asociado, cargar sus datos
        let productData = {
          description: "",
          reference_code: "",
          reference_url: "",
          category: "",
        };
        if (item.product_id && pData) {
          const prod = pData.find((p: Product) => p.id === item.product_id);
          if (prod) {
            productData = {
              description: prod.description || "",
              reference_code: prod.reference_code || "",
              reference_url: prod.reference_url || "",
              category: prod.category || "",
            };
          }
        }

        setPendingImageFile(null);
        form.reset({
          product_id: item.product_id || "custom",
          space_id: item.space_id || "none",
          supplier_id: item.supplier_id || "none",
          name: item.name || "",
          description: item.description || productData.description,
          reference_code: productData.reference_code,
          reference_url: productData.reference_url,
          category: productData.category,
          internal_reference: item.internal_reference || "",
          internal_notes: item.internal_notes || "",
          quantity: item.quantity?.toString() || "1",
          unit_cost:
            item.is_price_tbd && !item.unit_cost
              ? ""
              : item.unit_cost?.toString() || "0",
          markup: item.markup?.toString() || "20",
          unit_price:
            item.is_price_tbd && !item.unit_price
              ? ""
              : item.unit_price?.toString() || "0",
          image_url: item.image_url || "",
          is_excluded: item.is_excluded || false,
          is_price_tbd: item.is_price_tbd || false,
          tax_rate:
            item.tax_rate != null
              ? String(item.tax_rate)
              : safeProjectTax.toString(),
        });
        if (item.product_id && pData) {
          const prod = pData.find((p: Product) => p.id === item.product_id);
          if (prod) {
            setSelectedProduct(prod);
            setActiveTab("catalog");
          } else {
            setActiveTab("new");
          }
        } else {
          setActiveTab("new");
        }
      } else if (open && !item) {
        setPendingImageFile(null);
        setCreateOrigin(origin);
        const base = emptyFormDefaults(safeProjectTax.toString());
        const prefill: FormValues = {
          ...base,
          space_id: spaceId || "none",
          supplier_id: supplierId || "none",
          ...(initialValues
            ? {
                product_id: initialValues.product_id ?? base.product_id,
                space_id: initialValues.space_id ?? spaceId ?? base.space_id,
                supplier_id:
                  initialValues.supplier_id ?? supplierId ?? base.supplier_id,
                name: initialValues.name ?? "",
                description: initialValues.description ?? "",
                reference_code: initialValues.reference_code ?? "",
                reference_url: initialValues.reference_url ?? "",
                category: initialValues.category ?? "",
                internal_reference: initialValues.internal_reference ?? "",
                internal_notes: initialValues.internal_notes ?? "",
                quantity: initialValues.quantity ?? "1",
                unit_cost: initialValues.unit_cost ?? "",
                markup: initialValues.markup ?? "20",
                unit_price: initialValues.unit_price ?? "",
                image_url: initialValues.image_url ?? "",
                is_excluded: initialValues.is_excluded ?? false,
                is_price_tbd: initialValues.is_price_tbd ?? false,
                tax_rate: initialValues.tax_rate ?? safeProjectTax.toString(),
              }
            : {}),
        };
        form.reset(prefill);
        if (
          initialValues?.product_id &&
          initialValues.product_id !== "custom"
        ) {
          const prod = (pData || []).find(
            (p: Product) => p.id === initialValues.product_id
          );
          setSelectedProduct(prod ?? null);
          setActiveTab(prod ? "catalog" : "new");
        } else if (initialValues) {
          setSelectedProduct(null);
          setActiveTab(
            initialValues.product_id === "custom" || !initialValues.product_id
              ? "new"
              : "catalog"
          );
        } else {
          setSelectedProduct(null);
          setActiveTab("catalog");
        }
        setSearchQuery("");
      }
    }
    if (open) loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- emptyFormDefaults is stable shape
  }, [
    open,
    projectId,
    item,
    spaceId,
    supplierId,
    origin,
    initialValues,
    form,
    supabase,
  ]);

  const handleProductSelect = (productId: string) => {
    const prod = products.find((p) => p.id === productId);
    if (prod) {
      form.setValue("product_id", productId);
      setSelectedProduct(prod);
      form.setValue("name", prod.name);
      form.setValue("description", prod.description || "");
      form.setValue("reference_code", prod.reference_code || "");
      form.setValue("reference_url", prod.reference_url || "");
      form.setValue("category", prod.category || "");
      form.setValue("unit_cost", prod.cost_price.toString());
      form.setValue("image_url", prod.image_url || "");
      form.setValue("supplier_id", prod.supplier_id || "none");
    }
  };

  const handleTabChange = (value: string) => {
    setActiveTab(value);
    setSearchQuery("");
    setPendingImageFile(null);
    if (value === "new") {
      form.setValue("product_id", "custom");
      setSelectedProduct(null);
      // Limpiar solo campos de producto, mantener campos de project_item si ya tienen valores
      if (!isEditing) form.setValue("description", "");
      form.setValue("reference_code", "");
      form.setValue("reference_url", "");
      form.setValue("category", "");
      form.setValue("image_url", "");
      form.setValue(
        "supplier_id",
        initialValues?.supplier_id || supplierId || "none"
      );
    } else {
      form.setValue("product_id", "");
      setSelectedProduct(null);
      // Limpiar campos de producto cuando vuelve a catálogo
      if (!isEditing) form.setValue("description", "");
      form.setValue("reference_code", "");
      form.setValue("reference_url", "");
      form.setValue("category", "");
      form.setValue("image_url", "");
      form.setValue(
        "supplier_id",
        initialValues?.supplier_id || supplierId || "none"
      );
    }
  };

  async function onSubmit(
    values: z.infer<typeof formSchema> | FormValues,
    options?: { addAnother?: boolean }
  ) {
    const addAnother = options?.addAnother === true && !isEditing;
    try {
      if (
        pendingImageFile &&
        pendingImageFile.size > MAX_PRODUCT_IMAGE_SIZE_BYTES
      ) {
        throw new Error(
          t("imageTooLarge", { fileName: pendingImageFile.name })
        );
      }

      // Validar que el proveedor sea obligatorio cuando se crea un nuevo producto
      if (
        activeTab === "new" &&
        (!values.supplier_id || values.supplier_id === "none")
      ) {
        form.setError("supplier_id", {
          message: t("validationSupplierRequired"),
        });
        toast.error(t("toastSupplierRequired"));
        return;
      }

      // Validar que no se pueda marcar como excluido si está asociado a PO no cancelada
      if (values.is_excluded && item?.purchase_order_id) {
        // Verificar si la PO está cancelada
        const { data: poData } = await supabase
          .from("purchase_orders")
          .select("status")
          .eq("id", item.purchase_order_id)
          .single();

        if (poData && poData.status !== "cancelled") {
          toast.error(t("toastCannotExcludeWithActivePo"));
          form.setValue("is_excluded", false);
          return;
        }
      }

      let finalProductId =
        values.product_id === "custom" || activeTab === "new"
          ? null
          : values.product_id;

      // Si es un producto personalizado (no del catálogo), primero créalo en products
      if (
        (values.product_id === "custom" || activeTab === "new") &&
        !isEditing
      ) {
        if (!user?.id) {
          toast.error(t("toastUserError"));
          return;
        }

        const productData = buildCatalogProductInsertFromProject({
          name: values.name,
          description: values.description || "",
          reference_code: values.reference_code || "",
          reference_url: values.reference_url || null,
          category: values.category || "",
          unit_cost: values.unit_cost,
          image_url: values.image_url || null,
          supplier_id: values.supplier_id,
          user_id: user.id,
          projectCurrency,
          pendingImageUpload: !!pendingImageFile,
        });

        const { data: newProduct, error: productError } = await supabase
          .from("products")
          .insert([productData])
          .select()
          .single();

        if (productError) throw productError;
        finalProductId = newProduct.id;

        if (pendingImageFile) {
          const formData = new FormData();
          formData.append("file", pendingImageFile);
          formData.append("productId", newProduct.id);
          formData.append("projectId", projectId);
          const res = await fetch("/api/upload/product-image", {
            method: "POST",
            body: formData,
          });
          const uploadJson = (await res.json()) as {
            url?: string;
            error?: string;
            fileSizeBytes?: number;
            assetId?: string;
          };
          if (!res.ok) {
            const { error: rollbackError } = await supabase
              .from("products")
              .delete()
              .eq("id", newProduct.id);
            if (rollbackError) {
              reportError(
                rollbackError,
                "Error rolling back product after upload failure:"
              );
            }
            toast.error(uploadJson.error ?? t("toastUploadError"));
            setPendingImageFile(null);
            throw new Error(uploadJson.error ?? t("toastUploadError"));
          }
          if (uploadJson.url) {
            const updatePayload: {
              image_url: string;
              image_size_bytes?: number;
              asset_id?: string | null;
            } = {
              image_url: uploadJson.url,
            };
            if (uploadJson.fileSizeBytes != null)
              updatePayload.image_size_bytes = uploadJson.fileSizeBytes;
            if (uploadJson.assetId != null)
              updatePayload.asset_id = uploadJson.assetId;
            await supabase
              .from("products")
              .update(updatePayload)
              .eq("id", newProduct.id);
            values = { ...values, image_url: uploadJson.url };
          }
          setPendingImageFile(null);
        }
      }

      const data = {
        project_id: projectId,
        space_id:
          values.space_id === "none" || !values.space_id
            ? null
            : values.space_id,
        product_id: finalProductId,
        name: values.name,
        description: values.description || "",
        quantity: values.quantity,
        unit_cost: values.is_price_tbd ? 0 : values.unit_cost,
        markup: values.markup,
        unit_price: values.is_price_tbd ? 0 : values.unit_price,
        image_url: values.image_url,
        internal_reference: values.internal_reference || null,
        internal_notes: values.internal_notes?.trim() || null,
        is_price_tbd: values.is_price_tbd === true,
        is_excluded: excludeFromBudgetOptionEnabled
          ? values.is_excluded || false
          : false,
        tax_rate: lineTaxEditable
          ? (values.tax_rate ?? projectTaxRate)
          : projectTaxRate,
        ...(isEditing ? {} : { status: "pending" }),
      };

      if (isEditing && item?.id) {
        const prevImageUrl = (item.image_url || "").trim();
        const newImageUrl = (values.image_url || "").trim();
        if (prevImageUrl && prevImageUrl !== newImageUrl) {
          try {
            await fetch(
              `/api/upload/product-image?url=${encodeURIComponent(prevImageUrl)}`,
              { method: "DELETE" }
            );
          } catch (err) {
            reportError(err, "Error deleting previous image:");
          }
        }

        // Si estamos editando y el producto era custom, actualizar el producto también
        if (
          (values.product_id === "custom" || activeTab === "new") &&
          item.product_id
        ) {
          const productUpdate: Record<string, unknown> = {
            ...buildCatalogProductUpdateFromProject({
              name: values.name,
              reference_code: values.reference_code || "",
              reference_url: values.reference_url || null,
              category: values.category || "",
              unit_cost: values.unit_cost,
              image_url: values.image_url || null,
              supplier_id: values.supplier_id,
              projectCurrency,
            }),
          };
          if (uploadedImageSizeBytesRef.current != null) {
            productUpdate.image_size_bytes = uploadedImageSizeBytesRef.current;
          }
          if (values.image_url?.trim()) {
            if (uploadedAssetIdRef.current != null)
              productUpdate.asset_id = uploadedAssetIdRef.current;
          } else {
            productUpdate.asset_id = null;
          }
          await supabase
            .from("products")
            .update(productUpdate)
            .eq("id", item.product_id);
          uploadedImageSizeBytesRef.current = null;
          uploadedAssetIdRef.current = null;
        }

        const { error } = await supabase
          .from("project_items")
          .update(data)
          .eq("id", item.id);
        if (error) throw error;

        void trackUserEvent("project_updated", { project_id: projectId });

        toast.success(t("toastUpdated"));
        form.reset();
        onSuccess();
      } else {
        const { error } = await supabase.from("project_items").insert([data]);
        if (error) throw error;

        const source =
          activeTab === "catalog" &&
          values.product_id &&
          values.product_id !== "custom"
            ? ("catalog" as const)
            : ("manual" as const);
        const submitOrigin = resolveSubmitOrigin(createOrigin, addAnother);
        void trackUserEvent("budget_created", {
          project_id: projectId,
          source,
          origin: submitOrigin,
        });

        pushBudgetCreated({
          source,
          origin: submitOrigin,
        });

        if (user?.id) {
          try {
            const { data: authUser } = await supabase.auth.getUser();
            if (authUser?.user?.created_at) {
              const { checkAndPushActivation7d } =
                await import("@/lib/activation-tracker");
              void checkAndPushActivation7d({
                userId: user.id,
                signupAt: new Date(authUser.user.created_at),
              });
            }
          } catch {
            // Silently skip activation check in test/mock environments
          }
        }

        if (addAnother) {
          toast.success(t("toastLineAdded"));
          const kept = buildRepeatDefaults(
            {
              space_id: values.space_id || "none",
              supplier_id: values.supplier_id || "none",
              category: values.category || "",
            } as FormValues,
            emptyFormDefaults(
              projectTaxRate != null ? String(projectTaxRate) : ""
            ),
            ADD_ITEM_REPEAT_KEEP_KEYS
          );
          // Preserve string form fields after zod transform narrowed numbers
          const nextDefaults: FormValues = {
            ...emptyFormDefaults(
              projectTaxRate != null ? String(projectTaxRate) : ""
            ),
            space_id: String(kept.space_id ?? "none"),
            supplier_id: String(kept.supplier_id ?? "none"),
            category: String(kept.category ?? ""),
            quantity: "1",
            markup: "20",
          };
          form.reset(nextDefaults);
          setCreateOrigin(resolveNextCreateOrigin(createOrigin, true));
          setPendingImageFile(null);
          setSelectedProduct(null);
          setActiveTab("new");
          setSearchQuery("");
          onCreated?.();
          requestAnimationFrame(() => {
            form.setFocus("name");
          });
        } else {
          toast.success(t("toastCreated"));
          form.reset();
          onSuccess();
        }
      }
    } catch (error: unknown) {
      const demoMsg = getDemoAccountMessage(error, locale);
      if (demoMsg) {
        toast.error(`${demoMsg.title}. ${demoMsg.description}`, {
          duration: 5000,
        });
        return;
      }
      toast.error(error instanceof Error ? error.message : t("toastSaveError"));
    } finally {
      addAnotherIntentRef.current = false;
    }
  }

  // Sincronizar el valor del proveedor cuando la lista se actualiza y hay un proveedor pendiente
  useEffect(() => {
    if (pendingSupplierId && suppliers.length > 0) {
      const supplierExists = suppliers.some((s) => s.id === pendingSupplierId);
      if (supplierExists) {
        form.setValue("supplier_id", pendingSupplierId, {
          shouldValidate: true,
          shouldDirty: true,
        });
        setPendingSupplierId(null);
      }
    }
  }, [suppliers, pendingSupplierId, form]);

  const handleSupplierCreated = async (newSupplierId: string) => {
    await refetchSuppliers();
    setPendingSupplierId(newSupplierId);
    setIsSupplierDialogOpen(false);
  };

  const submitWithIntent = (addAnother: boolean) => {
    addAnotherIntentRef.current = addAnother;
    void form.handleSubmit((vals) =>
      onSubmit(vals, { addAnother: addAnotherIntentRef.current })
    )();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        fullScreenMobile
        className="max-h-[90vh] overflow-y-auto max-sm:overflow-hidden sm:max-w-4xl"
      >
        <DialogHeader className="max-sm:shrink-0 max-sm:p-6 max-sm:pb-2">
          <DialogTitle>
            {isEditing ? t("titleEdit") : t("titleNew")}
          </DialogTitle>
          <DialogDescription>
            {isEditing ? t("descriptionEdit") : t("descriptionNew")}
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              // Enter / primary submit: add-another when creating
              submitWithIntent(!isEditing);
            }}
            className="max-sm:flex max-sm:min-h-0 max-sm:flex-1 max-sm:flex-col max-sm:overflow-hidden"
          >
            <div className="space-y-4 max-sm:min-h-0 max-sm:flex-1 max-sm:overflow-y-auto max-sm:px-6">
              {/* Tabs para seleccionar producto */}
              <Tabs
                value={activeTab}
                onValueChange={handleTabChange}
                className="w-full"
              >
                <TabsList className="grid w-full grid-cols-2 rounded-b-none">
                  <TabsTrigger value="catalog">{t("tabCatalog")}</TabsTrigger>
                  <TabsTrigger value="new">{t("tabNewProduct")}</TabsTrigger>
                </TabsList>

                {/* Pestaña: Seleccionar del catálogo */}
                <TabsContent value="catalog" className="mt-0">
                  <div className="bg-muted space-y-4 rounded-t-none rounded-b-lg p-1">
                    <FormField
                      control={form.control}
                      name="product_id"
                      render={({ field }) => (
                        <FormItem>
                          <div className="space-y-3">
                            <div className="relative">
                              <Search className="text-muted-foreground absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 transform" />
                              <Input
                                placeholder={t("searchPlaceholder")}
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                className="bg-background pl-9"
                              />
                            </div>

                            {filteredProducts.length > 0 ? (
                              <div className="bg-background grid max-h-[300px] grid-cols-1 gap-3 overflow-y-auto rounded-md border p-2 sm:grid-cols-2 lg:grid-cols-3">
                                {filteredProducts.map((product) => (
                                  <CatalogProductSelectCard
                                    key={product.id}
                                    product={product}
                                    selected={field.value === product.id}
                                    onSelect={() => {
                                      field.onChange(product.id);
                                      handleProductSelect(product.id);
                                    }}
                                    onPreview={() => {
                                      setPreviewProduct(product);
                                      setIsProductModalOpen(true);
                                    }}
                                    viewDetailsLabel={t("viewDetails")}
                                    noImageLabel={t("noImage")}
                                    noSupplierLabel={t("noSupplier")}
                                  />
                                ))}
                              </div>
                            ) : (
                              <EmptyState
                                variant="inline"
                                icon={Package}
                                title={
                                  searchQuery
                                    ? t("emptySearch")
                                    : t("emptyCatalog")
                                }
                                description={
                                  searchQuery
                                    ? t("emptySearchDescription")
                                    : t("emptyCatalogDescription")
                                }
                                value={
                                  searchQuery
                                    ? t("emptySearchValue")
                                    : t("emptyCatalogValue")
                                }
                                action={
                                  searchQuery
                                    ? {
                                        label: t("clearSearch"),
                                        onClick: () => setSearchQuery(""),
                                      }
                                    : {
                                        label: t("createProduct"),
                                        onClick: () => setActiveTab("new"),
                                        icon: Plus,
                                      }
                                }
                                className="bg-background rounded-md border border-dashed"
                                contentClassName="py-8"
                              />
                            )}
                          </div>
                        </FormItem>
                      )}
                    />
                  </div>
                </TabsContent>

                {/* Pestaña: Nuevo Producto */}
                <TabsContent value="new" className="mt-0">
                  <div className="bg-muted space-y-4 rounded-t-none rounded-b-lg p-4">
                    <FormField
                      control={form.control}
                      name="name"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel required>
                            {t("productNameLabel")}
                          </FormLabel>
                          <FormControl>
                            <Input {...field} className="bg-background" />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <FormField
                        control={form.control}
                        name="supplier_id"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel required>{t("supplierLabel")}</FormLabel>
                            <div className="flex gap-2">
                              <Select
                                onValueChange={field.onChange}
                                value={field.value}
                              >
                                <FormControl>
                                  <SelectTrigger className="bg-background">
                                    <SelectValue
                                      placeholder={t("supplierPlaceholder")}
                                    />
                                  </SelectTrigger>
                                </FormControl>
                                <SelectContent>
                                  {suppliers.map((s) => (
                                    <SelectItem key={s.id} value={s.id}>
                                      {s.name}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                              <Button
                                type="button"
                                variant="outline"
                                size="icon"
                                onClick={() => setIsSupplierDialogOpen(true)}
                                title={t("addSupplierAria")}
                                aria-label={t("addSupplierAria")}
                              >
                                <Plus className="h-4 w-4" />
                              </Button>
                            </div>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      <FormField
                        control={form.control}
                        name="reference_code"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>{t("referenceLabel")}</FormLabel>
                            <FormControl>
                              <Input
                                placeholder={t("referencePlaceholder")}
                                {...field}
                                className="bg-background"
                              />
                            </FormControl>
                          </FormItem>
                        )}
                      />
                    </div>

                    <FormField
                      control={form.control}
                      name="reference_url"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>{t("referenceUrlLabel")}</FormLabel>
                          <FormControl>
                            <Input
                              type="url"
                              placeholder={t("referenceUrlPlaceholder")}
                              {...field}
                              className="bg-background"
                            />
                          </FormControl>
                        </FormItem>
                      )}
                    />

                    <FormField
                      control={form.control}
                      name="category"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>{t("categoryLabel")}</FormLabel>
                          <FormControl>
                            <Input
                              placeholder={t("categoryPlaceholder")}
                              {...field}
                              className="bg-background"
                            />
                          </FormControl>
                        </FormItem>
                      )}
                    />

                    <FormField
                      control={form.control}
                      name="image_url"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>{t("imageLabel")}</FormLabel>
                          {user?.id ? (
                            activeTab === "new" && !isEditing ? (
                              <ProductImageUpload
                                productId=""
                                projectId={projectId}
                                currentImageUrl={field.value || undefined}
                                deferUpload
                                onFileSelect={setPendingImageFile}
                                pendingFile={pendingImageFile}
                                onUploadSuccess={(url) => field.onChange(url)}
                                onUploadError={(msg) => toast.error(msg)}
                                className="mt-2"
                              />
                            ) : productIdForUpload ||
                              (form.watch("product_id") &&
                                form.watch("product_id") !== "custom") ? (
                              <ProductImageUpload
                                productId={
                                  productIdForUpload ||
                                  form.watch("product_id") ||
                                  ""
                                }
                                projectId={projectId}
                                currentImageUrl={field.value || undefined}
                                onUploadSuccess={(
                                  url,
                                  fileSizeBytes,
                                  assetId
                                ) => {
                                  field.onChange(url);
                                  uploadedImageSizeBytesRef.current =
                                    fileSizeBytes ?? null;
                                  uploadedAssetIdRef.current = assetId ?? null;
                                  toast.success(t("toastImageUploaded"));
                                }}
                                onUploadError={(msg) => toast.error(msg)}
                                className="mt-2"
                              />
                            ) : (
                              <p className="text-muted-foreground mt-2 text-sm">
                                {t("selectOrCreateForImage")}
                              </p>
                            )
                          ) : (
                            <div className="mt-2 space-y-2">
                              <Skeleton className="h-4 w-full" />
                              <Skeleton className="h-4 w-2/3" />
                            </div>
                          )}
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>
                </TabsContent>
              </Tabs>

              {/* Campos de project_item - siempre visibles */}
              <div className="space-y-4 border-t pt-4">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <FormField
                    control={form.control}
                    name="space_id"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t("locationLabel")}</FormLabel>
                        <Select
                          onValueChange={field.onChange}
                          value={field.value}
                        >
                          <FormControl>
                            <SelectTrigger className="bg-background">
                              <SelectValue
                                placeholder={t("spacePlaceholder")}
                              />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="none">
                              {t("spaceGeneralNone")}
                            </SelectItem>
                            {spaces.map((s) => (
                              <SelectItem key={s.id} value={s.id}>
                                {s.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="internal_reference"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t("codeLabel")}</FormLabel>
                        <FormControl>
                          <Input
                            placeholder={t("codePlaceholder")}
                            {...field}
                            className="bg-background"
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                <div
                  className={
                    lineTaxEditable
                      ? "grid grid-cols-2 gap-3 sm:grid-cols-[minmax(0,0.55fr)_minmax(0,1.15fr)_minmax(0,0.55fr)_minmax(0,1.15fr)_minmax(0,0.7fr)]"
                      : "grid grid-cols-2 gap-4 lg:grid-cols-4"
                  }
                >
                  <FormField
                    control={form.control}
                    name="quantity"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t("quantityLabel")}</FormLabel>
                        <FormControl>
                          <Input
                            type="number"
                            inputMode="numeric"
                            min={1}
                            step={1}
                            {...field}
                            onKeyDown={(e) => {
                              if (
                                shouldBlockNumericKey(e.key, "positive-integer")
                              ) {
                                e.preventDefault();
                              }
                            }}
                            className="bg-background"
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="unit_cost"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>
                          {appendCurrencyToLabel(
                            t("unitCostLabel"),
                            getCurrencySymbol(projectCurrency)
                          )}
                        </FormLabel>
                        <FormControl>
                          <Input
                            type="number"
                            inputMode="decimal"
                            min="0.01"
                            step="0.01"
                            disabled={isPriceTbd}
                            placeholder={
                              isPriceTbd ? t("priceTbdLabel") : undefined
                            }
                            {...field}
                            onKeyDown={(e) => {
                              if (
                                shouldBlockNumericKey(e.key, "positive-float")
                              ) {
                                e.preventDefault();
                              }
                            }}
                            className="bg-background"
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="markup"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t("markupLabel")}</FormLabel>
                        <FormControl>
                          <Input
                            type="number"
                            step="0.1"
                            disabled={isPriceTbd}
                            {...field}
                            className="bg-background"
                          />
                        </FormControl>
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="unit_price"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>
                          {appendCurrencyToLabel(
                            t("unitPriceLabel"),
                            getCurrencySymbol(projectCurrency)
                          )}
                        </FormLabel>
                        <FormControl>
                          <Input
                            type="number"
                            inputMode="decimal"
                            min="0.01"
                            step="0.01"
                            disabled={isPriceTbd}
                            placeholder={
                              isPriceTbd ? t("priceTbdLabel") : undefined
                            }
                            {...field}
                            onKeyDown={(e) => {
                              if (
                                shouldBlockNumericKey(e.key, "positive-float")
                              ) {
                                e.preventDefault();
                              }
                            }}
                            className="bg-background"
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  {lineTaxEditable && (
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
                              value={field.value ?? ""}
                              className="bg-background"
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  )}
                </div>

                <FormField
                  control={form.control}
                  name="is_price_tbd"
                  render={({ field }) => (
                    <FormItem className="flex flex-row items-start space-y-0 space-x-3 rounded-md border p-4">
                      <FormControl>
                        <Checkbox
                          checked={field.value === true}
                          onCheckedChange={(checked) => {
                            field.onChange(checked === true);
                            void form.clearErrors(["unit_cost", "unit_price"]);
                          }}
                        />
                      </FormControl>
                      <div className="space-y-1 leading-none">
                        <FormLabel className="cursor-pointer">
                          {t("priceTbdLabel")}
                        </FormLabel>
                        <p className="text-muted-foreground text-xs">
                          {t("priceTbdDescription")}
                        </p>
                      </div>
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="description"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t("descriptionForProjectLabel")}</FormLabel>
                      <FormControl>
                        <Textarea
                          placeholder={t("descriptionForProjectPlaceholder")}
                          {...field}
                          className="bg-background"
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="internal_notes"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t("internalNotesLabel")}</FormLabel>
                      <FormControl>
                        <Textarea
                          placeholder={t("internalNotesPlaceholder")}
                          {...field}
                          className="bg-background"
                        />
                      </FormControl>
                      <FormDescription>
                        {t("internalNotesDescription")}
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="is_excluded"
                  render={({ field }) => (
                    <FormItem
                      className={`flex flex-row items-start space-y-0 space-x-3 rounded-md border p-4 ${
                        !excludeFromBudgetOptionEnabled ? "opacity-60" : ""
                      }`}
                    >
                      <FormControl>
                        <Checkbox
                          checked={
                            excludeFromBudgetOptionEnabled ? field.value : false
                          }
                          onCheckedChange={(checked) => {
                            if (!excludeFromBudgetOptionEnabled) return;
                            field.onChange(checked);
                            // Validar si está asociado a PO no cancelada
                            if (checked && item?.purchase_order_id) {
                              supabase
                                .from("purchase_orders")
                                .select("status")
                                .eq("id", item.purchase_order_id)
                                .single()
                                .then(
                                  (res: {
                                    data: { status: string } | null;
                                  }) => {
                                    const poData = res.data;
                                    if (
                                      poData &&
                                      poData.status !== "cancelled"
                                    ) {
                                      toast.error(
                                        t("toastCannotExcludeWithActivePo")
                                      );
                                      field.onChange(false);
                                    }
                                  }
                                );
                            }
                          }}
                          disabled={!excludeFromBudgetOptionEnabled}
                        />
                      </FormControl>
                      <div className="space-y-1 leading-none">
                        <FormLabel className="cursor-pointer">
                          {t("excludeLabel")}
                        </FormLabel>
                        <p className="text-muted-foreground text-xs">
                          {t("excludeDescription")}
                        </p>
                        {!excludeFromBudgetOptionEnabled && (
                          <p className="text-muted-foreground mt-1 text-xs">
                            <Link href="/pricing" className="underline">
                              {t("upgradePlan")}
                            </Link>{" "}
                            {t("upgradeSuffix")}
                          </p>
                        )}
                        {item?.purchase_order_id &&
                          excludeFromBudgetOptionEnabled && (
                            <p className="mt-1 text-xs text-amber-600 dark:text-amber-400">
                              {t("activePoWarning")}
                            </p>
                          )}
                      </div>
                    </FormItem>
                  )}
                />
              </div>
            </div>

            <DialogFooter stickyMobile className="max-sm:flex-wrap">
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
              >
                {t("cancel")}
              </Button>
              {isEditing ? (
                <Button type="submit">{t("saveChanges")}</Button>
              ) : (
                <>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => submitWithIntent(false)}
                  >
                    {t("addToBudget")}
                  </Button>
                  <Button type="submit">{t("addAndCreateAnother")}</Button>
                </>
              )}
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>

      <ProductDetailModal
        open={isProductModalOpen}
        onOpenChange={setIsProductModalOpen}
        product={previewProduct}
      />

      <SupplierDialog
        open={isSupplierDialogOpen}
        onOpenChange={setIsSupplierDialogOpen}
        supplier={null}
        onSuccess={async (supplierId, meta) => {
          if (!supplierId) return;
          if (meta?.addAnother) {
            await refetchSuppliers();
            setPendingSupplierId(supplierId);
            return;
          }
          await handleSupplierCreated(supplierId);
        }}
      />
    </Dialog>
  );
}

import React, { useState } from "react";
import { ActivityIndicator, Alert, Linking, Modal, Pressable, ScrollView, Text, TextInput, TouchableOpacity, View } from "react-native";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ArrowLeft, Briefcase, Clock, CheckCircle2, FileText, MoreVertical, Search, XCircle } from "lucide-react-native";
import ArmutraAvatar from "@/components/ArmutraAvatar";
import { armutraApi, mediaUrl } from "@/utils/api";
import useAuth from "@/utils/auth/useAuth";
import { logError } from "@/utils/logger";
import { ACCENT, ACCENT_DARK, BG_SOFT, BORDER, CARD, PLACEHOLDER, TEXT_MAIN, TEXT_MUTED, TEXT_SUB } from "@/theme";

const STATUS = {
  pendente: { label: "Em análise", color: "#D97706", Icon: Clock },
  aceite: { label: "Aceite", color: "#16A34A", Icon: CheckCircle2 },
  recusada: { label: "Recusada", color: "#DC2626", Icon: XCircle },
};

function Badge({ estado }) {
  const item = STATUS[estado] || STATUS.pendente;
  const Icon = item.Icon;
  return (
    <View
      style={{
        backgroundColor: item.color + "18",
        borderRadius: 999,
        paddingHorizontal: 8,
        paddingVertical: 3,
        flexDirection: "row",
        alignItems: "center",
        gap: 4,
      }}
    >
      <Icon size={11} color={item.color} />
      <Text style={{ color: item.color, fontSize: 11, fontWeight: "800" }}>{item.label}</Text>
    </View>
  );
}

function SmallButton({ label, onPress, tone = "dark" }) {
  const filled = tone === "accent";
  const danger = tone === "danger";
  return (
    <TouchableOpacity
      onPress={onPress}
      style={{
        paddingHorizontal: 10,
        minHeight: 32,
        borderRadius: 8,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: filled ? ACCENT : danger ? "#DC262618" : CARD,
        borderWidth: 1,
        borderColor: filled ? ACCENT : danger ? "#DC2626" : BORDER,
      }}
    >
      <Text style={{ color: filled ? "#fff" : danger ? "#DC2626" : TEXT_MAIN, fontSize: 12, fontWeight: "700" }}>{label}</Text>
    </TouchableOpacity>
  );
}

function Empty({ text, action, onPress }) {
  return (
    <View style={{ alignItems: "center", paddingVertical: 32, gap: 12 }}>
      <Text style={{ color: TEXT_SUB, textAlign: "center" }}>{text}</Text>
      {!!action && (
        <TouchableOpacity
          onPress={onPress}
          style={{ backgroundColor: ACCENT, borderRadius: 12, paddingHorizontal: 16, paddingVertical: 10 }}
        >
          <Text style={{ color: "#fff", fontWeight: "700" }}>{action}</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

/* ─────────────────────────────────────────────
   Empresa: lista as vagas publicadas + candidatos recebidos
───────────────────────────────────────────── */
function EmpresaView({ token, userId, router, openJobId, setOpenJobId, selectedApplicationId, setSelectedApplicationId }) {
  const queryClient = useQueryClient();
  const [optionsJob, setOptionsJob] = useState(null);
  const [optionsApplication, setOptionsApplication] = useState(null);
  const [failedCoverIds, setFailedCoverIds] = useState({});
  const [jobSearch, setJobSearch] = useState("");
  const [jobStatus, setJobStatus] = useState("Todos");

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["jobs"] });

  const jobs = useQuery({
    queryKey: ["jobs", "mine", token, userId],
    enabled: !!token,
    queryFn: () => armutraApi.getMyJobs(token, userId),
  });

  const jobPosts = useQuery({
    queryKey: ["profile-posts", userId],
    enabled: !!userId,
    queryFn: () => armutraApi.getMyPosts(userId),
  });

  const applications = useQuery({
    queryKey: ["jobs", "applications", openJobId],
    enabled: !!openJobId,
    queryFn: () => armutraApi.getJobApplications(openJobId, token),
  });

  const received = useQuery({
    queryKey: ["jobs", "received-applications", token, userId],
    enabled: !!token,
    queryFn: async () => {
      const ownJobs = await armutraApi.getMyJobs(token, userId);
      const groups = await Promise.all(
        ownJobs.map(async (job) => {
          const rows = await armutraApi.getJobApplications(job.id, token);
          return rows.map((row) => ({ ...row, vaga_titulo: row.vaga_titulo || job.titulo }));
        })
      );
      return groups.flat();
    },
  });

  const setStatus = useMutation({
    mutationFn: ({ jobId, applicationId, estado }) =>
      armutraApi.updateApplication(jobId, applicationId, estado, token),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["jobs", "applications", openJobId] });
      queryClient.invalidateQueries({ queryKey: ["jobs", "received-applications"] });
      refresh();
    },
    onError: (error) => {
      logError("application-status", error);
      Alert.alert("Candidatura", error.message);
    },
  });

  const setJobState = useMutation({
    mutationFn: ({ jobId, estado }) => armutraApi.updateJob(jobId, { estado }, token),
    onSuccess: refresh,
    onError: (error) => Alert.alert("Vaga", error.message),
  });

  const removeJob = useMutation({
    mutationFn: (jobId) => armutraApi.deleteJob(jobId, token),
    onSuccess: () => {
      setOpenJobId(null);
      refresh();
    },
    onError: (error) => Alert.alert("Vaga", error.message),
  });

  const confirmDelete = (job) => {
    Alert.alert("Apagar vaga", `Apagar "${job.titulo}" e as candidaturas?`, [
      { text: "Cancelar", style: "cancel" },
      { text: "Apagar", style: "destructive", onPress: () => removeJob.mutate(job.id) },
    ]);
  };

  const showJobOptions = (job) => {
    setOptionsJob(job);
  };

  const visibleJobs = (jobs.data || []).filter((job) => {
    const text = `${job.titulo || ""} ${job.descricao || job.description || ""}`.toLowerCase();
    const status = String(job.estado || job.status || "aberta").toLowerCase();
    return text.includes(jobSearch.toLowerCase()) && (jobStatus === "Todos" || status === jobStatus);
  });

  return (
    <>
    <ScrollView contentContainerStyle={{ padding: 16, gap: 10, paddingBottom: 40 }}>
      {/* As candidaturas são exibidas apenas dentro dos detalhes da vaga. */}
      {false && !openJobId && (received.data || []).length > 0 && (
        <>
          {received.data.map((item) => (
              <View key={item.id} style={cardStyle}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                  <ArmutraAvatar uri={mediaUrl(item.candidato_foto)} name={item.candidato_nome} size={40} />
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                      <Text style={{ flex: 1, fontWeight: "800", color: TEXT_MAIN }} numberOfLines={1}>
                        {item.candidato_nome || "Candidato"}
                      </Text>
                      <Badge estado={item.estado} />
                    </View>
                    <Text style={{ color: TEXT_SUB, marginTop: 2 }} numberOfLines={1}>
                      {item.vaga_titulo || "Vaga"}
                    </Text>
                  </View>
                </View>
                {!!item.mensagem && (
                  <Text style={{ color: TEXT_MAIN, marginTop: 8 }} numberOfLines={3}>
                    {item.mensagem}
                  </Text>
                )}
                {!!item.cv_url && (
                  <TouchableOpacity
                    onPress={() => Linking.openURL(item.cv_url)}
                    style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 6 }}
                  >
                    <FileText size={14} color={ACCENT} />
                    <Text style={{ color: ACCENT, fontSize: 12, fontWeight: "700" }}>Ver Documento</Text>
                  </TouchableOpacity>
                )}
                <View style={{ flexDirection: "row", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
                  <SmallButton
                    label="Aceitar"
                    tone={item.estado === "aceite" ? "accent" : "default"}
                    onPress={() =>
                      setStatus.mutate({ jobId: item.job_id, applicationId: item.id, estado: "aceite" })
                    }
                  />
                  <SmallButton
                    label="Recusar"
                    tone={item.estado === "recusada" ? "danger" : "default"}
                    onPress={() =>
                      setStatus.mutate({ jobId: item.job_id, applicationId: item.id, estado: "recusada" })
                    }
                  />
                  <SmallButton
                    label="Mensagem"
                    onPress={() =>
                      router.push({
                        pathname: "/messages",
                        params: { userId: item.candidato_user_id, nome: item.candidato_nome || "" },
                      })
                    }
                  />
                </View>
              </View>
            ))
          }
        </>
      )}

      {!openJobId && <View style={{ gap: 10, marginBottom: 4 }}>
        <View style={{ flexDirection: "row", alignItems: "center", backgroundColor: CARD, borderWidth: 1, borderColor: BORDER, borderRadius: 12, paddingHorizontal: 12, height: 44 }}>
          <Search size={17} color={TEXT_SUB} />
          <TextInput value={jobSearch} onChangeText={setJobSearch} placeholder="Pesquisar nas suas vagas..." placeholderTextColor={PLACEHOLDER} style={{ flex: 1, marginLeft: 8, color: TEXT_MAIN }} />
        </View>
        <View style={{ flexDirection: "row", gap: 8 }}>
          {["Todos", "aberta", "fechada"].map((status) => <TouchableOpacity key={status} onPress={() => setJobStatus(status)} style={{ paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, backgroundColor: jobStatus === status ? ACCENT : CARD, borderWidth: 1, borderColor: jobStatus === status ? ACCENT : BORDER }}><Text style={{ color: jobStatus === status ? "#fff" : TEXT_SUB, fontSize: 12, fontWeight: "700" }}>{status === "Todos" ? status : status === "aberta" ? "Abertas" : "Fechadas"}</Text></TouchableOpacity>)}
        </View>
      </View>}

      {/* Vagas da empresa */}
      <Text style={{ fontSize: 13, fontWeight: "700", color: TEXT_SUB, marginTop: 8, marginBottom: 4 }}>
        {openJobId ? "Candidaturas recebidas" : "As suas vagas"}
      </Text>
      {jobs.isLoading ? (
        <ActivityIndicator color={ACCENT} />
      ) : (jobs.data || []).length === 0 ? (
        <Empty
          text="Ainda não publicou vagas."
          action="Criar vaga"
          onPress={() => router.push("/create-job")}
        />
      ) : (
        visibleJobs.filter((job) => !openJobId || job.id === openJobId).map((job) => {
          const open = openJobId === job.id;
          const closed = job.estado === "fechada";
          const linkedPost = (jobPosts.data || []).find((post) => String(post.jobId) === String(job.id));
          const coverUri = job.image || job.image_url || linkedPost?.image || job.logo || mediaUrl(job.raw?.empresa_foto);
          return (
            <View key={job.id} style={open ? { gap: 10 } : cardStyle}>
              {!open && (
              <TouchableOpacity
                onPress={() => setOpenJobId(job.id)}
                onLongPress={() => showJobOptions(job)}
                delayLongPress={400}
                activeOpacity={0.78}
                style={{ flexDirection: "row", alignItems: "stretch", gap: 12 }}
              >
                <View style={{ display: "none" }}>
                  <Text style={{ fontWeight: "800", color: TEXT_MAIN, fontSize: 16 }}>{job.titulo}</Text>
                  <Text style={{ color: TEXT_SUB, marginTop: 3, fontSize: 13 }}>
                    {job.candidaturas || 0} candidatura{(job.candidaturas || 0) === 1 ? "" : "s"} · {job.salario}
                  </Text>
                  <Text
                    style={{
                      color: closed ? "#DC2626" : "#16A34A",
                      marginTop: 3,
                      fontWeight: "700",
                      fontSize: 12,
                    }}
                  >
                    {closed ? "Fechada" : "Aberta"} · {job.localizacao}
                  </Text>
                </View>

                {/* Imagem da vaga na direita */}
                {coverUri && !failedCoverIds[job.id] ? (
                  <Image
                    source={{ uri: coverUri }}
                    style={{ width: 92, height: 106, borderRadius: 12, backgroundColor: BORDER }}
                    contentFit="cover"
                    onError={() => setFailedCoverIds((current) => ({ ...current, [job.id]: true }))}
                  />
                ) : (
                  <View
                    style={{
                      width: 92,
                      height: 106,
                      borderRadius: 12,
                      backgroundColor: ACCENT + "15",
                      alignItems: "center",
                      justifyContent: "center",
                      borderWidth: 1,
                      borderColor: BORDER,
                    }}
                  >
                    <Briefcase size={22} color={ACCENT} />
                  </View>
                )}

                <View style={{ flex: 1, minHeight: 106 }}>
                  <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 6 }}>
                    <Text style={{ flex: 1, fontWeight: "800", color: TEXT_MAIN, fontSize: 16 }} numberOfLines={2}>
                      {job.titulo}
                    </Text>
                    <View style={{ backgroundColor: closed ? "#FEE2E2" : "#DCFCE7", borderRadius: 999, paddingHorizontal: 8, paddingVertical: 4 }}>
                      <Text style={{ color: closed ? "#B91C1C" : "#166534", fontSize: 11, fontWeight: "800" }}>
                        {closed ? "Fechada" : "Aberta"}
                      </Text>
                    </View>
                    <TouchableOpacity
                      onPress={() => showJobOptions(job)}
                      hitSlop={10}
                      accessibilityRole="button"
                      accessibilityLabel={`Opções para ${job.titulo}`}
                      style={{ padding: 2, marginTop: -2 }}
                    >
                      <MoreVertical size={20} color={TEXT_MUTED} />
                    </TouchableOpacity>
                  </View>
                  <Text style={{ color: TEXT_SUB, marginTop: 5, fontSize: 13, lineHeight: 18 }} numberOfLines={3}>
                    {job.descricao || job.description || "Sem descrição disponível."}
                  </Text>
                  <Text style={{ color: TEXT_SUB, marginTop: 6, fontSize: 12 }} numberOfLines={1}>
                    {job.candidaturas || 0} candidatura{(job.candidaturas || 0) === 1 ? "" : "s"} · {job.salario || "Salário a combinar"}
                  </Text>
                  <Text style={{ color: closed ? "#DC2626" : "#16A34A", marginTop: 3, fontWeight: "700", fontSize: 12 }} numberOfLines={1}>
                    {closed ? "Fechada" : "Aberta"} · {job.localizacao || "Localização não indicada"}
                  </Text>
                </View>
              </TouchableOpacity>
              )}

              {open && (
                <View style={{ marginTop: 12, gap: 10 }}>
                  <View style={{ backgroundColor: CARD, borderWidth: 1, borderColor: BORDER, borderRadius: 14, padding: 12, flexDirection: "row", gap: 12 }}>
                    {coverUri && !failedCoverIds[job.id] ? (
                      <Image
                        source={{ uri: coverUri }}
                        style={{ width: 76, height: 76, borderRadius: 10, backgroundColor: BORDER }}
                        contentFit="cover"
                        onError={() => setFailedCoverIds((current) => ({ ...current, [job.id]: true }))}
                      />
                    ) : (
                      <View style={{ width: 76, height: 76, borderRadius: 10, backgroundColor: ACCENT + "15", alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: BORDER }}>
                        <Briefcase size={22} color={ACCENT} />
                      </View>
                    )}
                    <View style={{ flex: 1, justifyContent: "center" }}>
                      <Text style={{ color: TEXT_MAIN, fontSize: 17, fontWeight: "800" }} numberOfLines={2}>{job.titulo}</Text>
                      <Text style={{ color: TEXT_SUB, marginTop: 4 }} numberOfLines={2}>{job.descricao || job.description || "Sem descrição disponível."}</Text>
                    </View>
                  </View>
                  {applications.isLoading ? (
                    <ActivityIndicator color={ACCENT} />
                  ) : (applications.data || []).length === 0 ? (
                    <Text style={{ color: TEXT_SUB }}>Sem candidaturas nesta vaga.</Text>
                  ) : (
                    (applications.data || []).filter((item) => !selectedApplicationId || item.id === selectedApplicationId).map((item) => (
                      <View
                        key={item.id}
                        style={{ backgroundColor: CARD, borderRadius: 12, padding: 10, gap: 8, borderWidth: 1, borderColor: BORDER, shadowColor: "#000", shadowOpacity: 0.05, shadowRadius: 3, shadowOffset: { width: 0, height: 1 }, elevation: 1 }}
                      >
                        <TouchableOpacity
                          onPress={() => setSelectedApplicationId(item.id)}
                          onLongPress={() => router.push({ pathname: "/messages", params: { userId: item.candidato_user_id, nome: item.candidato_nome || "" } })}
                          delayLongPress={350}
                          style={{ flexDirection: "row", gap: 10, alignItems: "center" }}
                        >
                          <ArmutraAvatar
                            uri={mediaUrl(item.candidato_foto)}
                            name={item.candidato_nome}
                            size={40}
                          />
                          <View style={{ flex: 1 }}>
                            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                              <Text style={{ fontWeight: "700", color: TEXT_MAIN, flex: 1 }}>
                                {item.candidato_nome || "Candidato"}
                              </Text>
                              <Badge estado={item.estado} />
                              <TouchableOpacity onPress={() => setOptionsApplication({ ...item, jobId: job.id })} hitSlop={10}>
                                <MoreVertical size={20} color={TEXT_MUTED} />
                              </TouchableOpacity>
                            </View>
                            <Text style={{ color: TEXT_SUB, marginTop: 2 }} numberOfLines={3}>
                              {item.mensagem || "Sem mensagem"}
                            </Text>
                            {!!item.cv_url && (
                              <TouchableOpacity
                                onPress={() => Linking.openURL(item.cv_url)}
                                style={{ flexDirection: "row", alignItems: "center", gap: 4, marginTop: 4 }}
                              >
                                <FileText size={13} color={ACCENT} />
                                <Text style={{ color: ACCENT, fontSize: 12, fontWeight: "700" }}>Ver documentos</Text>
                              </TouchableOpacity>
                            )}
                          </View>
                        </TouchableOpacity>
                      </View>
                    ))
                  )}
                </View>
              )}
            </View>
          );
        })
      )}
    </ScrollView>
    <Modal visible={!!optionsJob} transparent animationType="fade" onRequestClose={() => setOptionsJob(null)}>
      <Pressable
        onPress={() => setOptionsJob(null)}
        style={{ flex: 1, justifyContent: "flex-end", backgroundColor: "#00000055" }}
      >
        <Pressable
          onPress={() => {}}
          style={{ backgroundColor: CARD, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, paddingBottom: 34, gap: 8 }}
        >
          <View style={{ width: 38, height: 4, borderRadius: 99, backgroundColor: BORDER, alignSelf: "center", marginBottom: 8 }} />
          <Text style={{ color: TEXT_MAIN, fontSize: 17, fontWeight: "800" }} numberOfLines={1}>
            {optionsJob?.titulo || "Opções da vaga"}
          </Text>
          <Text style={{ color: TEXT_SUB, fontSize: 13, marginBottom: 8 }}>Gerir esta vaga</Text>
          <TouchableOpacity
            onPress={() => {
              const closed = optionsJob?.estado === "fechada";
              setJobState.mutate({ jobId: optionsJob.id, estado: closed ? "aberta" : "fechada" });
              setOptionsJob(null);
            }}
            style={{ paddingVertical: 13, paddingHorizontal: 4 }}
          >
            <Text style={{ color: TEXT_MAIN, fontSize: 16, fontWeight: "700" }}>
              {optionsJob?.estado === "fechada" ? "Reabrir vaga" : "Fechar vaga"}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => {
              const job = optionsJob;
              setOptionsJob(null);
              confirmDelete(job);
            }}
            style={{ paddingVertical: 13, paddingHorizontal: 4 }}
          >
            <Text style={{ color: "#DC2626", fontSize: 16, fontWeight: "700" }}>Apagar vaga</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => setOptionsJob(null)} style={{ alignItems: "center", paddingTop: 10, paddingBottom: 2 }}>
            <Text style={{ color: ACCENT, fontSize: 16, fontWeight: "800" }}>Cancelar</Text>
          </TouchableOpacity>
        </Pressable>
      </Pressable>
    </Modal>
    <Modal visible={!!optionsApplication} transparent animationType="slide" onRequestClose={() => setOptionsApplication(null)}>
      <Pressable onPress={() => setOptionsApplication(null)} style={{ flex: 1, justifyContent: "flex-end", backgroundColor: "#00000055" }}>
        <Pressable onPress={() => {}} style={{ backgroundColor: CARD, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, paddingBottom: 34, gap: 8 }}>
          <View style={{ width: 38, height: 4, borderRadius: 99, backgroundColor: BORDER, alignSelf: "center" }} />
          <Text style={{ color: TEXT_MAIN, fontSize: 17, fontWeight: "800" }}>{optionsApplication?.candidato_nome || "Candidatura"}</Text>
          <TouchableOpacity onPress={() => { setStatus.mutate({ jobId: optionsApplication.jobId, applicationId: optionsApplication.id, estado: "aceite" }); setOptionsApplication(null); }} style={{ paddingVertical: 13 }}><Text style={{ color: "#166534", fontSize: 16, fontWeight: "700" }}>Aceitar candidatura</Text></TouchableOpacity>
          <TouchableOpacity onPress={() => { setStatus.mutate({ jobId: optionsApplication.jobId, applicationId: optionsApplication.id, estado: "recusada" }); setOptionsApplication(null); }} style={{ paddingVertical: 13 }}><Text style={{ color: "#B91C1C", fontSize: 16, fontWeight: "700" }}>Recusar candidatura</Text></TouchableOpacity>
          <TouchableOpacity onPress={() => { router.push({ pathname: "/messages", params: { userId: optionsApplication.candidato_user_id, nome: optionsApplication.candidato_nome || "" } }); setOptionsApplication(null); }} style={{ paddingVertical: 13 }}><Text style={{ color: TEXT_MAIN, fontSize: 16, fontWeight: "700" }}>Enviar mensagem</Text></TouchableOpacity>
          <TouchableOpacity onPress={() => { router.push({ pathname: "/public-profile", params: { kind: "user", id: optionsApplication.candidato_user_id } }); setOptionsApplication(null); }} style={{ paddingVertical: 13 }}><Text style={{ color: TEXT_MAIN, fontSize: 16, fontWeight: "700" }}>Ver perfil</Text></TouchableOpacity>
        </Pressable>
      </Pressable>
    </Modal>
    </>
  );
}

/* ─────────────────────────────────────────────
   Candidato: lista as candidaturas que enviou
───────────────────────────────────────────── */
function CandidatoView({ token, userId, router }) {
  const myApplications = useQuery({
    queryKey: ["jobs", "my-applications", token, userId],
    enabled: !!token,
    queryFn: () => armutraApi.getMyApplications(token, userId),
  });

  const list = myApplications.data || [];

  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 10, paddingBottom: 40 }}>
      <Text style={{ fontSize: 13, fontWeight: "700", color: TEXT_SUB, marginBottom: 4 }}>
        As minhas candidaturas
      </Text>

      {myApplications.isLoading ? (
        <ActivityIndicator color={ACCENT} style={{ marginTop: 24 }} />
      ) : list.length === 0 ? (
        <Empty
          text={"Ainda não te candidataste a nenhuma vaga.\nExplora as vagas disponíveis!"}
          action="Ver vagas"
          onPress={() => router.push("/(tabs)/vagas")}
        />
      ) : (
        list.map((item) => {
          // Normalizar campos — a API pode retornar variantes diferentes
          const jobTitle =
            item.vaga_titulo || item.job_title || item.titulo || "Vaga";
          const companyName =
            item.empresa_nome || item.company_name || item.empresa || null;
          const estado = item.estado || "pendente";

          return (
            <TouchableOpacity
              key={item.id}
              activeOpacity={0.8}
              onPress={() => {
                if (item.job_id || item.vaga_id) {
                  router.push({
                    pathname: "/content-detail",
                    params: { type: "vaga", id: item.job_id || item.vaga_id },
                  });
                }
              }}
              style={cardStyle}
            >
              <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12 }}>
                <View style={{ flex: 1 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 4 }}>
                    <Badge estado={estado} />
                  </View>
                  <Text style={{ fontWeight: "800", color: TEXT_MAIN, fontSize: 16 }} numberOfLines={2}>
                    {jobTitle}
                  </Text>
                  {!!companyName && (
                    <Text style={{ color: TEXT_SUB, fontSize: 13, marginTop: 3 }} numberOfLines={1}>
                      {companyName}
                    </Text>
                  )}
                </View>

                {/* Imagem da vaga na direita */}
                {item.job_image || item.empresa_foto ? (
                  <Image
                    source={{ uri: item.job_image || item.empresa_foto }}
                    style={{ width: 52, height: 52, borderRadius: 12, backgroundColor: BORDER }}
                    contentFit="cover"
                  />
                ) : (
                  <View
                    style={{
                      width: 52,
                      height: 52,
                      borderRadius: 12,
                      backgroundColor: ACCENT + "15",
                      alignItems: "center",
                      justifyContent: "center",
                      borderWidth: 1,
                      borderColor: BORDER,
                    }}
                  >
                    <Briefcase size={22} color={ACCENT} />
                  </View>
                )}
              </View>

              {!!item.mensagem && (
                <Text style={{ color: TEXT_SUB, fontSize: 13, marginTop: 10, lineHeight: 19 }} numberOfLines={3}>
                  {item.mensagem}
                </Text>
              )}

              {!!item.cv_url && (
                <TouchableOpacity
                  onPress={() => Linking.openURL(item.cv_url)}
                  style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 6 }}
                >
                  <FileText size={14} color={ACCENT} />
                  <Text style={{ color: ACCENT, fontSize: 12, fontWeight: "700" }}>Ver documentos</Text>
                </TouchableOpacity>
              )}

              {!!item.criado_em && (
                <Text style={{ color: TEXT_MUTED, fontSize: 11, marginTop: 8 }}>
                  Enviada em{" "}
                  {new Date(item.criado_em).toLocaleDateString("pt-MZ", {
                    day: "2-digit",
                    month: "short",
                    year: "numeric",
                  })}
                </Text>
              )}
            </TouchableOpacity>
          );
        })
      )}
    </ScrollView>
  );
}

/* ─────────────────────────────────────────────
   Ecrã principal — decide a view pelo tipo de conta
───────────────────────────────────────────── */
export default function MinhasVagasScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { auth } = useAuth();
  const [openCompanyJobId, setOpenCompanyJobId] = useState(null);
  const [selectedApplicationId, setSelectedApplicationId] = useState(null);
  const token = auth?.accessToken;
  const isCompany =
    auth?.user?.tipo === "empresa" || auth?.user?.user_type === "empresa";

  const title = isCompany
    ? (selectedApplicationId ? "Detalhes da candidatura" : openCompanyJobId ? "Candidaturas da vaga" : "Gestão de Vagas")
    : "Minhas Candidaturas";

  return (
    <View style={{ flex: 1, backgroundColor: BG_SOFT, paddingTop: insets.top }}>
      {/* Cabeçalho */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 12,
          paddingHorizontal: 16,
          paddingVertical: 12,
          borderBottomWidth: 1,
          borderBottomColor: BORDER,
          backgroundColor: CARD,
        }}
      >
        <TouchableOpacity onPress={() => {
          if (isCompany && selectedApplicationId) return setSelectedApplicationId(null);
          if (isCompany && openCompanyJobId) return setOpenCompanyJobId(null);
          router.back();
        }}>
          <ArrowLeft size={22} color={TEXT_MAIN} />
        </TouchableOpacity>
        <Text style={{ flex: 1, fontSize: 18, fontWeight: "800", color: TEXT_MAIN }}>
          {title}
        </Text>
        {isCompany && (
          <TouchableOpacity
            onPress={() => router.push("/create-job")}
            style={{
              backgroundColor: ACCENT,
              paddingHorizontal: 14,
              paddingVertical: 7,
              borderRadius: 20,
            }}
          >
            <Text style={{ color: "#fff", fontWeight: "800", fontSize: 13 }}>+ Nova vaga</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Conteúdo por tipo de perfil */}
      {!token ? (
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 24 }}>
          <Text style={{ color: TEXT_SUB, textAlign: "center", lineHeight: 22 }}>
            Entre na sua conta para continuar.
          </Text>
          <TouchableOpacity
            onPress={() => router.push("/(tabs)/perfil")}
            style={{ marginTop: 16, backgroundColor: ACCENT, borderRadius: 12, paddingHorizontal: 20, paddingVertical: 10 }}
          >
            <Text style={{ color: "#fff", fontWeight: "700" }}>Entrar</Text>
          </TouchableOpacity>
        </View>
      ) : isCompany ? (
        <EmpresaView
          token={token}
          userId={auth?.user?.id}
          router={router}
          openJobId={openCompanyJobId}
          setOpenJobId={(jobId) => {
            setSelectedApplicationId(null);
            setOpenCompanyJobId(jobId);
          }}
          selectedApplicationId={selectedApplicationId}
          setSelectedApplicationId={setSelectedApplicationId}
        />
      ) : (
        <CandidatoView token={token} userId={auth?.user?.id} router={router} />
      )}
    </View>
  );
}

const cardStyle = {
  backgroundColor: CARD,
  borderRadius: 16,
  borderWidth: 1,
  borderColor: BORDER,
  padding: 14,
};

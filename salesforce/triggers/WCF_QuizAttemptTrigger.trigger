/** Quiz tries: works out the result once a trainer marks the written answers, and keeps Module Progress in step. See WCF_Training. */
trigger WCF_QuizAttemptTrigger on WCF_Quiz_Attempt__c (before update, after insert, after update) {
    if (Trigger.isBefore) WCF_Training.beforeUpdate(Trigger.new, Trigger.oldMap);
    else WCF_Training.afterChange(Trigger.new);
}
